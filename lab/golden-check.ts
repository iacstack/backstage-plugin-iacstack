import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { access, settings, client, authorized, Call } from '../plugins/backend/src/access';
import { preview } from '../plugins/backend/src/golden';
import { inventory } from '../plugins/backend/src/router';
import { startLab } from '../demo/lab';

async function check() {
  const dir = process.env.IACSTACK_LAB!;
  const revision = process.argv[2];
  assert.match(revision, /^[a-f0-9]{40}$/);
  const api = readFileSync(join(dir, 'golden.url'), 'utf8').trim();
  assert.match(api, /^https:\/\/127\.0\.0\.1:\d+$/);
  const config = parse(readFileSync('examples/golden-config.yaml', 'utf8'));
  Object.assign(config.catalog, {
    owner: 'iacstack',
    repository: 'backstage-plugin-iacstack',
    revision: 'fb0aeeae07c927a66f3c948d83dcf71e348a285d',
  });
  config.catalog.golden.published[0].commit = revision;
  for (const g of config.grants) g.tokenFile = join(dir, g.user.split('/').pop() + '.token');
  const scopes = settings.parse([
    {
      ...config,
      api,
      caFile: join(dir, 'golden.ca'),
      cluster: 'golden',
      namespace: 'day2-operations',
      team: 'alpha',
      environment: 'sandbox',
      entities: [],
      deployment: { namespace: 'platform', name: 'portal', version: 'v0.5.0' },
    },
  ]);
  const [a] = access(scopes, 'user:default/squad', new Set(['fleet', 'consume', 'topology']));
  const c = await client(a);
  for (const verb of ['create', 'patch', 'update'])
    assert.equal(await authorized(c, verb, 'iacstacks'), false);
  const github: Call = async (path, method = 'GET') => {
    assert.equal(method, 'GET');
    assert.equal(
      path,
      '/repos/iacstack/backstage-plugin-iacstack/contents/blueprints/commerce/v1.yaml?ref=' +
        revision,
    );
    const res = await fetch('https://api.github.com' + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  const { files } = await preview(
    c,
    {
      mode: 'consume',
      cluster: 'golden',
      namespace: 'day2-operations',
      name: 'commerce',
      version: 'v1',
      service: 'orders',
      values: { 'ec2.size': 'medium', 'ec2.replicas': 2, 'rds.backup': true },
    },
    github,
  );
  assert.equal(files.length, 4);
  for (const f of files)
    assert.equal(f.content, readFileSync(join('examples/golden', f.path), 'utf8'));
  console.log('PASS real public Git read and 4 matching YAML files at', revision);
  const data = await inventory(a);
  assert.equal(data.status, 'Connected');
  assert.equal(data.rows?.length, 4);
  for (const f of files) {
    const row = data.rows!.find((r) => r.name === f.name);
    assert.equal(row?.state, 'ready');
    assert.equal(row.reason, 'NoChanges');
    assert.deepEqual(
      row.dependencies,
      (parse(f.content).spec.dependsOn ?? []).map((d: { name: string }) => d.name),
    );
    console.log(row.name, row.state, row.reason, row.dependencies);
  }
  console.log('PASS live fleet, graph and denied stack writes');
  const host = await startLab(scopes);
  try {
    const legacy = await host.api('squad', 'golden/preview', {
      mode: 'design',
      cluster: 'golden',
      namespace: 'day2-operations',
      definition: parse(readFileSync('blueprints/commerce/v1.yaml', 'utf8')),
    });
    assert.equal(legacy.status, 403);
    const result = await host.api('squad', 'fleet');
    assert.equal(result.status, 200);
    const group = result.data.groups[0];
    assert.equal(group.golden.mode, 'consume');
    assert.equal(group.rows.length, 4);
    assert.equal(group.golden.types, undefined);
    const item = group.rows.find((r: { name: string }) => r.name === 'orders-ansible');
    const status = await host.api(
      'squad',
      'golden/day2-operations/orders-ansible/' + item.uid + '/status',
    );
    assert.equal(status.data.retry.reason, 'NoRetryInV050');
    assert.equal((await host.api('designer', 'fleet')).data.groups[0].golden.mode, 'design');
    assert.equal((await host.api('other', 'fleet')).status, 403);
    console.log('PASS packaged Backstage plugin, scope restrictions, v0.5.0 status');
  } finally {
    await host.stop();
  }
}
check().catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(-3));
  process.exit(1);
});
