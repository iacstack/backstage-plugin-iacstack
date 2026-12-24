// Two live, disposable Kind endpoints. The loopback relay never terminates TLS.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { connect, createServer, Socket } from 'node:net';
import { createServer as tlsServer } from 'node:https';
import { setTimeout as sleep } from 'node:timers/promises';
import { labConfig, startLab } from '../demo/lab';
import { access, authorized, client, connection, resources } from '../plugins/backend/src/access';
const root = process.env.IACSTACK_LAB!;
const file = (name: string) => join(root, name);
async function test() {
  const scopes = labConfig();
  const [east, west] = scopes;
  if (process.env.ONLY_RELAY !== '1') {
    const granted = (user: string) =>
      access(scopes, 'user:default/' + user, new Set(['fleet', 'run', 'decide', 'detail']))[0];
    const operator = granted('operator'),
      alpha = granted('alpha'),
      reviewer = granted('reviewer');
    const bind = (tokenFile: string) =>
      client({ ...operator, grant: { ...operator.grant, tokenFile } });
    assert.equal(
      (await client(alpha)).grant.identity,
      'system:serviceaccount:day2-operations:portal-alpha',
    );
    await assert.rejects(bind(alpha.grant.tokenFile), /Forbidden/);
    const revocable = await bind(file('bound.token'));
    assert.equal(await authorized(revocable, 'create', resources.run), true);
    assert.equal(await authorized(await client(reviewer), 'create', resources.run), false);
    assert.equal(await authorized(await client(alpha), 'create', resources.approval), false);
    console.log('PASS live SSR identity mismatch and SSAR actor separation');
    writeFileSync(file('bound.ready'), 'verified');
    const deadline = Date.now() + 125000;
    let rejected = false;
    while (Date.now() < deadline) {
      try {
        await bind(file('bound.token'));
      } catch (e) {
        assert.match((e as Error).message, /Forbidden/);
        rejected = true;
        break;
      }
      await sleep(2000);
    }
    assert.ok(rejected);
    assert.equal(await authorized(revocable, 'create', resources.run), false);
    assert.equal(await authorized(await client(operator), 'create', resources.run), true);
    console.log(
      'PASS bound token accepted, revoked, then refused at SSR and SSAR without fallback',
    );
  }
  const upstream = new URL(west.api);
  assert.equal(upstream.hostname, '127.0.0.1');
  const sockets = new Set<Socket>();
  let mode = 'forward';
  const server = createServer((s) => {
    sockets.add(s);
    s.on('error', () => s.destroy()).on('close', () => sockets.delete(s));
    if (mode === 'reset') s.destroy();
    if (mode !== 'forward') return;
    const remote = connect(Number(upstream.port), '127.0.0.1');
    remote.on('error', () => s.destroy());
    s.on('close', () => remote.destroy());
    remote.pipe(s).pipe(remote);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  west.api = 'https://127.0.0.1:' + addr.port;
  const host = await startLab(scopes);
  try {
    async function fleet(status: string) {
      const r = await host.api('operator', 'fleet');
      assert.equal(r.status, 200);
      const [a, b] = r.data.groups;
      assert.equal(a.cluster, 'east');
      assert.equal(a.status, 'Connected');
      assert.ok(a.rows.length);
      assert.equal(b.cluster, 'west');
      assert.equal(b.status, status);
      if (status === 'Connected') assert.ok(b.rows.length);
      else assert.equal(Object.hasOwn(b, 'rows'), false);
    }
    await fleet('Connected');
    mode = 'reset';
    for (const socket of sockets) socket.destroy();
    await fleet('Unavailable');
    mode = 'timeout';
    const start = Date.now();
    await fleet('Unavailable');
    const elapsed = Date.now() - start;
    assert.ok(elapsed >= 5100 && elapsed < 12000);
    mode = 'forward';
    await fleet('Connected');
    console.log(
      'PASS real west connection reset, stalled TLS timeout and recovery, east retained, ms',
      elapsed,
    );
    for (let round = 0; round < 3; round++) {
      await Promise.all([
        fleet('Connected'),
        fleet('Connected'),
        ...['alpha', 'beta', 'reviewer', 'outsider'].map(async (user) => {
          const r = await host.api(user, 'fleet');
          if (user === 'outsider') assert.equal(r.status, 403);
          else {
            assert.equal(r.status, 200);
            assert.deepEqual(
              r.data.groups.map((g: { cluster: string }) => g.cluster),
              [user === 'beta' ? 'west' : 'east'],
            );
          }
        }),
      ]);
      await sleep(300);
    }
    console.log('PASS 3 rounds x 6 concurrent broker calls, no mixed identities or destinations');
  } finally {
    await host.stop();
    for (const s of sockets) s.destroy();
    server.close();
  }
  west.api = upstream.origin;
  const [, w] = access(scopes, 'user:default/operator', new Set(['fleet']));
  await assert.rejects(client({ ...w, scope: { ...west, caFile: east.caFile } }), /Unavailable/);
  await client(w);
  const load = (name: string) => readFileSync(file(name));
  for (const variant of ['valid', 'expired']) {
    const tls = tlsServer({ key: load('fixture.key'), cert: load(variant + '.crt') }, (_req, res) =>
      res.end('{"ok":true}'),
    );
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    try {
      const a = tls.address();
      assert.ok(a && typeof a === 'object');
      const query = connection('https://127.0.0.1:' + a.port, 'synthetic', load('testca.crt'));
      if (variant === 'valid') assert.deepEqual(await query('/version'), { ok: true });
      else await assert.rejects(query('/version'), /Unavailable/);
    } finally {
      tls.close();
    }
  }
  console.log(
    'PASS mismatched Kind CA refused, real CA recovery and local TLS positive/expired pair',
  );
}
test().catch((e) => {
  console.error('Resilience failure', e.message, e.stack?.split('\n').slice(-2));
  process.exit(1);
});
