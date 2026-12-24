import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigReader } from '@backstage/config';
import { settings } from '../plugins/backend/src/access';
import { repository, unavailable } from '../plugins/backend/src/scm';
import { transport } from '../lab/scm-transport';

const pin = 'a'.repeat(40);
const catalog = {
  owner: 'example',
  repository: 'infra',
  branch: 'review',
  module: 'https://github.com/example/modules',
  revision: pin,
  aliases: { network: 'net', ec2: 'server', database: 'db', ansible: 'app' },
  templates: ['environment'],
};
function scope(values: object = {}, sourceHosts: string[] = []) {
  return settings.parse([
    {
      cluster: 'east',
      namespace: 'ops',
      environment: 'dev',
      team: 'alpha',
      entities: [],
      sourceHosts,
      api: 'https://kube.example.org',
      deployment: { namespace: 'system', name: 'portal', version: 'v0.5.0' },
      grants: [],
      catalog: { ...catalog, ...values },
    },
  ])[0];
}
const path = 'infra/east/ops/payments.yaml';
const blueprint = 'blueprints/commerce/v1.yaml';
const change = {
  files: [{ path, content: 'kind: IaCStack\n' }],
  head: 'iacstack/' + 'e'.repeat(32),
  title: 'Request payments',
  description: 'Please review',
  reserved: [path, path.replace('.yaml', '.json')],
};
async function setup(t: TestContext, provider: 'github' | 'gitlab', enterprise = false) {
  const dir = await mkdtemp(join(tmpdir(), 'iacstack-scm-'));
  await writeFile(join(dir, 'untrusted.txt'), 'must not be included');
  const net = transport('example/infra', 'review', pin, provider, enterprise);
  t.after(async () => {
    net.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const target = scope({ provider, host: net.host });
  const repo = () =>
    repository(net.config)(target, {
      task: { id: 'fixture' },
      createTemporaryDirectory: async () => dir,
      getInitiatorCredentials: async () => {
        throw Error('unexpected');
      },
    });
  return { net, repo };
}
for (const provider of ['github', 'gitlab'] as const) {
  test(
    provider +
      ' official action sends only previewed bytes to an existing repo and immutable read uses the pin',
    async (t) => {
      const { net, repo } = await setup(t, provider);
      net.files.set(blueprint, 'name: commerce\n');
      const api = await repo();
      assert.equal(await api.read(blueprint, pin), 'name: commerce\n');
      const url = await api.publish(change);
      assert.equal(
        url,
        'https://' +
          net.host +
          '/example/infra/' +
          (provider === 'github' ? 'pull/1' : '-/merge_requests/1'),
      );
      assert.deepEqual(net.receipts, [
        { files: change.files, base: 'review', head: change.head, url },
      ]);
      await assert.rejects((await repo()).publish(change), /AlreadyExists/);
      assert.deepEqual(
        net.writes,
        provider === 'github'
          ? ['/git/blobs', '/git/trees', '/git/commits', '/git/refs', '/pulls']
          : ['/repository/branches', '/repository/commits', '/merge_requests'],
      );
    },
  );
  for (const fault of ['race', 'stale', 'badUrl', 'failed', 'denied'] as const)
    test(provider + ' rejects ' + fault + ' without base update or automatic retry', async (t) => {
      const { net, repo } = await setup(t, provider);
      net.faults[fault] = true;
      await assert.rejects((await repo()).publish(change));
      assert.equal(net.receipts.length, fault === 'badUrl' ? 1 : 0);
      assert.ok(!net.requests.some((r) => /PATCH|PUT|DELETE|\/merge$/.test(r)));
      if (fault === 'failed') {
        assert.equal(net.refs.size, 1);
        await assert.rejects((await repo()).publish(change), /AlreadyExists/);
      }
      if (fault === 'denied') assert.equal(net.writes.length, 0);
    });
  test(
    provider + ' refuses alternate extension and parallel proposals have one winner',
    async (t) => {
      const { net, repo } = await setup(t, provider);
      net.files.set(change.reserved[1], '{}');
      await assert.rejects((await repo()).publish(change), /AlreadyExists/);
      assert.equal(net.writes.length, 0);
      net.files.clear();
      const outcomes = await Promise.allSettled(
        [repo(), repo()].map(async (r) => (await r).publish(change)),
      );
      assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
      assert.equal(net.receipts.length, 1);
    },
  );
}
test('GitHub Enterprise binds REST, GraphQL and the PR URL to the approved host', async (t) => {
  const { repo, net } = await setup(t, 'github', true);
  const link = await (await repo()).publish(change);
  assert.equal(link, 'https://github.example.test/example/infra/pull/1');
  assert.equal(net.receipts.length, 1);
});
test('GitHub legacy default and fail closed on implicit fork', async (t) => {
  const { net, repo } = await setup(t, 'github');
  net.faults.fork = true;
  await assert.rejects((await repo()).publish(change));
  assert.equal(net.writes.length, 0);
  assert.ok(!net.requests.some((r) => r.includes('/forks') || r.endsWith('/user')));
  await repository(net.config)(scope());
});
test('explicit integration, provider and module boundaries', async () => {
  const resolve = repository(new ConfigReader({}));
  for (const provider of ['azure', 'bitbucketServer', 'bitbucketCloud']) {
    const s = scope({ provider, host: 'git.example.test' });
    assert.match(unavailable(s.catalog!)!, /unavailable/);
    await assert.rejects(resolve(s), /Unsupported/);
  }
  for (const values of [
    { host: 'git.example.test' },
    { provider: 'gitlab' },
    { provider: 'gitlab', host: 'attacker.test/path' },
    { module: 'https://git.example.test/example/modules' },
    { action: 'publish:github' },
    { branch: 'feature/../../main' },
  ])
    assert.throws(() => scope(values));
  await assert.rejects(resolve(scope({ provider: 'gitlab', host: 'github.com' })));
  const values = {
    provider: 'gitlab',
    host: 'git.example.test',
    module: 'https://git.example.test/example/modules',
  };
  assert.throws(() => scope(values));
  assert.doesNotThrow(() => scope(values, ['git.example.test']));
});
