import { startLab, labConfig } from '../demo/lab';
import { client, authorized, access, resources } from '../plugins/backend/src/access';
import { inventory } from '../plugins/backend/src/router';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
async function main() {
  const { api, stop } = await startLab();
  try {
    const durations = [];
    let fleet;
    for (let i = 0; i < 22; i++) {
      const start = performance.now();
      const response = await api('operator', 'fleet');
      if (i > 1) durations.push(Math.round(performance.now() - start));
      assert.equal(response.status, 200);
      fleet = response.data;
    }
    durations.sort((a, b) => a - b);
    let total = 0;
    for (const group of fleet.groups) {
      const cli = JSON.parse(
        readFileSync(resolve(process.env.IACSTACK_LAB!, group.cluster + '.cli.json'), 'utf8'),
      );
      assert.equal(group.status, 'Connected');
      assert.equal(cli.length, group.rows.length);
      for (const r of group.rows) {
        const expected = cli.find((s: any) => s.name === r.name && s.namespace === r.namespace);
        assert.equal(r.state, expected.state);
        assert.equal(r.reason, expected.reason);
        assert.equal(r.driftPending, expected.driftPending);
      }
      total += cli.length;
    }
    console.log(
      JSON.stringify({
        total,
        cli: 'match',
        ms: durations,
        p95: durations[18],
        rssMiB: Math.round(process.memoryUsage().rss / 1048576),
      }),
    );
    const scopes = labConfig();
    const [alpha] = access(scopes, 'user:default/alpha', new Set(['fleet', 'run']));
    const [reviewer] = access(scopes, 'user:default/reviewer', new Set(['fleet', 'decide']));
    const a = await client(alpha),
      r = await client(reviewer);
    assert.equal(await authorized(a, 'create', resources.approval), false);
    assert.equal(await authorized(r, 'create', resources.run), false);
    assert.equal(await authorized(r, 'create', resources.approval), true);
    assert.equal(await authorized(a, 'patch', resources.stack, 'local-day2'), false);
    assert.equal(await authorized(a, 'patch', resources.slot, 'other'), false);
    assert.equal(await authorized(a, 'create', resources.run), true);
    const [east, west] = access(scopes, 'user:default/operator', new Set(['fleet']));
    const broken = {
      ...west,
      scope: { ...west.scope, caFile: resolve(process.env.IACSTACK_LAB!, 'missing-ca') },
    };
    const partial = await Promise.all([inventory(east), inventory(broken)]);
    assert.equal(partial[0].status, 'Connected');
    assert.equal(partial[1].status, 'Unavailable');
    assert.ok(!('rows' in partial[1]));
    assert.equal((await inventory(west)).status, 'Connected');
    const denied = await inventory({
      ...east,
      grant: { ...east.grant, tokenFile: r.grant.tokenFile },
    });
    assert.equal(denied.status, 'Forbidden');
    console.log('RBAC, wrong token, partial scope and recovery passed');
  } finally {
    await stop();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
