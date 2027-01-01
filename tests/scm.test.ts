import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigReader } from '@backstage/config';
import { readFileSync } from 'node:fs';
import { goldenInput } from '../plugins/backend/src/blueprint';
import { access, labRevision, settings } from '../plugins/backend/src/access';
import { repository, unavailable } from '../plugins/backend/src/scm';
import { deliverComposition, previewComposition } from '../plugins/backend/src/platform';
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
      deployment: { namespace: 'system', name: 'portal', version: 'v0.6.0' },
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
  reserved: [path, path.replace('.yaml', '.json'), path.replace('.yaml', '.yml')],
};
async function setup(
  t: TestContext,
  provider: 'github' | 'gitlab',
  enterprise = false,
  golden = false,
) {
  const dir = await mkdtemp(join(tmpdir(), 'iacstack-scm-'));
  await writeFile(join(dir, 'untrusted.txt'), 'must not be included');
  const net = transport('example/infra', 'review', pin, provider, enterprise);
  t.after(async () => {
    net.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const target = scope({ provider, host: net.host });
  if (golden) {
    target.cluster = 'golden';
    target.namespace = 'day2-operations';
  }
  const repo = (namespace = target.namespace) =>
    repository(net.config)(
      { ...target, namespace },
      {
        task: { id: 'fixture' },
        createTemporaryDirectory: async () => dir,
        getInitiatorCredentials: async () => {
          throw Error('unexpected');
        },
      },
    );
  return { net, repo };
}
for (const provider of ['github', 'gitlab'] as const) {
  test(
    provider + ' I6 preparation sends only the previewed parent through the local transport',
    async (t) => {
      const { net, repo } = await setup(t, provider);
      const vector = (file: string) =>
        JSON.parse(
          readFileSync(
            'conformance/controller/0.9.0/' + labRevision.slice(0, 7) + '/' + file + '.json',
            'utf8',
          ),
        );
      const request = vector('request');
      const { templateRef, parameters } = request.spec;
      const preview = () =>
        previewComposition(
          {
            tenant: 'lab',
            user: 'user:default/reviewer',
            cluster: 'east',
            namespace: request.metadata.namespace,
            grant: 'db',
            policy: 'a'.repeat(64),
            configRevision: 'demo',
            pin: { ...templateRef, commit: vector('ready').status.template.commit },
            delivery: { mode: 'git', repository: 'b'.repeat(64), base: pin, root: 'infra' },
          },
          vector('capabilities'),
          vector('catalog'),
          { model: 'composition', name: request.metadata.name, templateRef, parameters },
          Date.parse('2026-01-01T00:00:00Z'),
        );
      const proposal = preview();
      assert.equal(proposal.specDigest, vector('preview').specDigest);
      const result = await deliverComposition(proposal.stamp, async () => preview(), {
        mode: 'git',
        task: 'fixture',
        scm: await repo(request.metadata.namespace),
      });
      assert.equal(result.state, 'proposed');
      assert.equal(net.receipts.length, 1);
      assert.deepEqual(net.receipts[0].files, [
        { path: 'infra/east/payments/payments-db.yaml', content: proposal.content },
      ]);
      assert.deepEqual(JSON.parse(proposal.content), request);
    },
  );
  test(
    provider + ' verifies a reviewed head and merge independently of untrusted link metadata',
    async (t) => {
      const { net, repo } = await setup(t, provider);
      const ref = { task: 'fixture', number: 1, head: 'b'.repeat(40) };
      const body = 'Synthetic. Task fixture. Review target review';
      const root = 'https://' + net.host + '/example/infra';
      const target = { full_name: 'example/infra' };
      Object.assign(
        net.merged,
        { merge_commit_sha: pin },
        provider === 'github'
          ? {
              number: 1,
              merged: true,
              head: { repo: target, sha: ref.head },
              base: { repo: target, ref: 'review' },
              body,
              html_url: root + '/pull/1',
            }
          : {
              iid: 1,
              state: 'merged',
              target_project_id: 7,
              source_project_id: 7,
              sha: ref.head,
              target_branch: 'review',
              description: body,
              web_url: root + '/-/merge_requests/1',
            },
      );
      const api = await repo();
      assert.equal(await api.verify!(ref, pin), true);
      assert.equal(await api.verify!(ref, 'd'.repeat(40)), false);
      assert.equal(await api.verify!({ ...ref, head: pin }, pin), false);
      assert.equal(await api.verify!({ ...ref, task: 'different' }, pin), false);
      const key = provider === 'github' ? 'html_url' : 'web_url';
      const url = net.merged[key];
      net.merged[key] = 'https://evil.invalid/example/infra/pull/1';
      assert.equal(await api.verify!(ref, pin), false);
      net.merged[key] = url;
      if (provider === 'github')
        net.merged.head = { repo: { full_name: 'fork/infra' }, sha: ref.head };
      else {
        delete net.merged.source_project_id;
        delete net.merged.target_project_id;
      }
      assert.equal(await api.verify!(ref, pin), false);
      net.faults.denied = true;
      await assert.rejects(api.verify!(ref, pin));
      assert.equal(net.writes.length, 0);
    },
  );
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

for (const [provider, enterprise] of [
  ['github', false],
  ['github', true],
  ['gitlab', false],
] as const) {
  const who = enterprise ? 'GHE' : provider;
  for (const fault of [
    'unauthorized',
    'rate',
    'wrongRef',
    'wrongDiff',
    'tampered',
    'moved',
    'disconnect',
    ...(enterprise ? (['denied', 'failed', 'race', 'badUrl'] as const) : []),
  ] as const) {
    test(who + ' rejects ' + fault + ' without replay or merge', async (t) => {
      const { net, repo } = await setup(t, provider, enterprise);
      net.faults[fault] = true;
      await assert.rejects((await repo()).publish(change));
      assert.equal(net.receipts.length, ['disconnect', 'badUrl'].includes(fault) ? 1 : 0);
      if (['unauthorized', 'rate', 'wrongRef', 'denied'].includes(fault))
        assert.equal(net.writes.length, 0);
      if (fault === 'disconnect') {
        const count = net.writes.length;
        await assert.rejects((await repo()).publish(change), /AlreadyExists/);
        assert.equal(net.writes.length, count);
      }
      assert.ok(!net.requests.some((r) => /PATCH|PUT|DELETE|\/merge$/.test(r)));
    });
  }
  test(
    who + ' fences workspace, alternate extensions and blueprint read before transport',
    async (t) => {
      const { net, repo } = await setup(t, provider, enterprise);
      const api = await repo();
      for (const path of [
        '../x.yaml',
        '/tmp/x.yaml',
        'blueprints/../v1.yaml',
        'blueprints/foo/v0.yaml',
        'blueprints/foo%2fb/v1.yaml',
        'infra/west/ops/b.yaml',
        'infra/east/other/b.yaml',
        'infra/east/ops/./x.yaml',
        'infra/east/ops/..\\x.yaml',
        'infra/east/ops/x%252fy.yaml',
        'infra/east/ops/ｘ.yaml',
        '.github/workflows/job.yaml',
      ]) {
        await assert.rejects(
          api.publish({ ...change, files: [{ path, content: 'bad' }], reserved: [path] }),
        );
        await assert.rejects(api.read(path, pin));
      }
      for (const overrides of [
        { head: 'main' },
        { files: [...change.files, ...change.files] },
        { reserved: [path] },
        { reserved: [...change.reserved, '../x'] },
        { files: [...change.files, { path: blueprint, content: 'x' }] },
      ])
        await assert.rejects(api.publish({ ...change, ...overrides }));
      assert.equal(net.requests.length, 0);
    },
  );
}
test('typed inputs and catalog refuse separators, aliases, scope injection, credentials and arbitrary action', () => {
  const input = {
    mode: 'consume',
    cluster: 'east',
    namespace: 'ops',
    name: 'commerce',
    version: 'v1',
    service: 'payments',
    values: {},
  };
  assert.ok(goldenInput.safeParse(input).success);
  for (const value of [
    '.',
    '..',
    'foo/../bar',
    'a\\b',
    '%2E%2E',
    'a%2Fb',
    'a%5cb',
    '%252f',
    'foo\u0000',
    'pay\n',
    'a／b',
    'pаy',
    '-bad',
    'a.',
    'UPPER',
    'a'.repeat(64),
  ]) {
    for (const key of ['cluster', 'namespace', 'service', 'name'])
      assert.equal(goldenInput.safeParse({ ...input, [key]: value }).success, false);
    for (const key of ['owner', 'repository', 'branch'])
      assert.throws(() => scope({ [key]: value }));
  }
  for (const key of [
    'token',
    'credential',
    'action',
    'host',
    'repoUrl',
    'path',
    'target',
    'base',
    'workflow',
    'scope',
    'branchName',
  ]) {
    assert.equal(goldenInput.safeParse({ ...input, [key]: 'untrusted' }).success, false);
    assert.throws(() => scope({ [key]: 'untrusted' }));
  }
});
test('reviewer cannot acquire operator, author or requester scopes on a second cluster', () => {
  const grant = {
    identity: 'portal:reviewer',
    tokenFile: '/dev/null',
    user: 'user:default/reviewer',
    actions: ['decide'],
  };
  const east = { ...scope(), grants: [grant] };
  for (const role of ['run', 'reconcile', 'retry', 'consume', 'template', 'design']) {
    const west = {
      ...scope(),
      cluster: 'west',
      api: 'https://west.example.org',
      grants: [{ ...grant, actions: [role] }],
    };
    assert.throws(() => settings.parse([east, west]));
    assert.throws(() => settings.parse([west, east]));
  }
});
for (const [provider, enterprise] of [
  ['github', false],
  ['github', true],
  ['gitlab', false],
] as const) {
  test(
    (enterprise ? 'GHE' : provider) +
      ' checks a blueprint followed by the four-file Golden Path diff',
    async (t) => {
      const { net, repo } = await setup(t, provider, enterprise, true);
      const definition = readFileSync('blueprints/commerce/v1.yaml', 'utf8');
      await (
        await repo()
      ).publish({
        ...change,
        files: [{ path: blueprint, content: definition }],
        reserved: [blueprint],
      });
      net.files.set(blueprint, definition);
      const api = await repo();
      assert.equal(await api.read(blueprint, pin), definition);
      const files = ['ansible', 'ec2', 'network', 'rds'].map((kind) => {
        const filename = 'orders-' + kind + '.yaml';
        return {
          path: 'infra/golden/day2-operations/' + filename,
          content: readFileSync('examples/golden/infra/golden/day2-operations/' + filename, 'utf8'),
        };
      });
      await api.publish({
        ...change,
        head: 'iacstack/' + 'f'.repeat(32),
        files,
        reserved: files.flatMap((f) =>
          ['.json', '.yml', '.yaml'].map((ext) => f.path.replace('.yaml', ext)),
        ),
      });
      assert.equal(net.receipts.length, 2);
      assert.deepEqual(
        net.receipts[1].files.slice().sort((a, b) => a.path.localeCompare(b.path)),
        files,
      );
    },
  );
}
test('separate design, consume, decision and operator grants intersect with the effective policy', () => {
  const roles = ['design', 'consume', 'decide', 'retry'] as const;
  const grants = roles.map((id) => ({
    identity: 'portal:' + id,
    tokenFile: '/lab/' + id,
    user: 'user:default/' + id,
    actions: ['fleet', id],
  }));
  const scopes = settings.parse([{ ...scope(), grants }]);
  for (const grant of grants) {
    const [a] = access(scopes, grant.user, new Set(roles));
    assert.deepEqual(roles.filter(a.allowed), [grant.actions[1]]);
    assert.equal(a.allowed('fleet'), false);
    const [read] = access(scopes, grant.user, new Set(['fleet']));
    assert.equal(read.allowed('fleet'), true);
    assert.deepEqual(roles.filter(read.allowed), []);
  }
  assert.equal(access(scopes, 'user:default/other', new Set(roles)).length, 0);
});
for (const provider of ['github', 'gitlab'] as const) {
  test(
    provider + ' exact versioned proposal receipt is read-only and rechecks diff, body and base',
    async (t) => {
      const { net, repo } = await setup(t, provider);
      const proposal = {
        ...change,
        base: pin,
        description: 'From Backstage. Task scope1. Review target.',
      };
      const url = await (await repo()).publish(proposal);
      const before = net.writes.length;
      assert.equal(await (await repo()).publish(proposal), url);
      await assert.rejects((await repo()).publish({ ...proposal, description: 'other task' }));
      await assert.rejects((await repo()).publish({ ...proposal, base: 'd'.repeat(40) }));
      net.faults.tampered = true;
      await assert.rejects((await repo()).publish(proposal));
      assert.equal(net.writes.length, before);
      assert.equal(net.receipts.length, 1);
    },
  );
}

import { sha256 } from '../plugins/backend/src/offering';
test('D01–D03 GitHub proposal readback checks current head, scoped files and actual merged bytes', async (t) => {
  const { net, repo } = await setup(t, 'github');
  const target = { full_name: 'example/infra' };
  const url = 'https://github.com/example/infra/pull/1';
  const branch = change.head;
  net.files.set(path, change.files[0].content);
  Object.assign(net.merged, {
    created_at: '2026-12-29T00:00:00Z',
    html_url: url,
    number: 1,
    state: 'open',
    merged: false,
    changed_files: 1,
    head: { repo: target, sha: pin, ref: branch },
    base: { repo: target, ref: 'review' },
  });
  const api = await repo();
  const files = [{ path, digest: sha256(change.files[0].content) }];
  const observe = () => api.observe!(1, branch, files, pin);
  assert.equal((await observe()).observation.state, 'open');
  net.merged.state = 'closed';
  assert.equal((await observe()).observation.state, 'closed');
  Object.assign(net.merged, {
    merged: true,
    merged_at: '2026-12-29T00:01:00Z',
    merge_commit_sha: pin,
  });
  assert.equal((await observe()).observation.commit, pin);
  await assert.rejects(api.observe!(1, branch, files, 'b'.repeat(40)));
  net.files.set(path, 'changed');
  await assert.rejects(observe());
  assert.equal(net.writes.length, 0);
});

test('A02 installed GitHub client requires a protected branch and independent current approval for policy and definition', async (t) => {
  const net = transport('example/infra', 'review', pin);
  t.after(() => net.stop());
  const head = 'b'.repeat(40);
  const actor = { type: 'User', login: 'reviewer' };
  const project = { full_name: 'example/infra' };
  const tree = [
    { path: '.iacstack/audience.json', mode: '100644', sha: pin, size: 2, type: 'blob' },
    { path: blueprint, mode: '100644', sha: head, size: 2, type: 'blob' },
  ];
  const branch = { protected: true, commit: { sha: pin } };
  const reviews = [
    { user: actor, state: 'APPROVED', commit_id: head, submitted_at: '2026-12-29T01:00:00Z' },
  ];
  const responses = new Map<string, unknown>([
    ['/branches/review', branch],
    ['/git/trees/' + pin, { truncated: false, tree }],
    ['/git/trees/' + head, { truncated: false, tree }],
    ['/commits', [{ sha: pin }]],
    [
      '/commits/' + pin + '/pulls',
      [
        {
          number: 1,
          user: { login: 'creator' },
          merged_at: '2026-12-29T02:00:00Z',
          base: { repo: project, ref: 'review' },
          head: { repo: project, sha: head },
          merge_commit_sha: pin,
        },
      ],
    ],
    ['/pulls/1/reviews', reviews],
    ...[pin, head].map((sha): [string, unknown] => [
      '/git/blobs/' + sha,
      { encoding: 'base64', content: 'e30=' },
    ]),
  ]);
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    assert.equal(req.method, 'GET');
    const root = 'https://api.github.com/repos/example/infra';
    assert(req.url.startsWith(root + '/'));
    const key = req.url.slice(root.length).split('?')[0];
    assert(responses.has(key), key);
    return Response.json(responses.get(key));
  };
  const api = await repository(net.config)({ ...scope(), purpose: 'design' });
  const load = () => api.snapshot!(pin, { reviewers: ['reviewer'], owners: ['reviewer'] });
  assert.deepEqual((await load()).files, [{ path: blueprint, commit: pin, text: '{}' }]);
  branch.protected = false;
  await assert.rejects(load());
  branch.protected = true;
  actor.login = 'creator';
  await assert.rejects(api.snapshot!(pin, { reviewers: ['creator'], owners: ['creator'] }));
  actor.login = 'reviewer';
  reviews[0].commit_id = pin;
  await assert.rejects(load());
  reviews[0].commit_id = head;
  await assert.rejects(api.snapshot!(pin, { reviewers: ['reviewer'], owners: ['another'] }));
});

for (const provider of ['github', 'gitlab'] as const) {
  test(
    provider +
      ' recovers one lost response by independently checking the task, parent, diff, head and merge',
    async (t) => {
      const { net, repo } = await setup(t, provider);
      const request = '667c7684-e350-4898-a977-06a27235ebc4';
      const description = 'Backstage. Task fixture. Review target. Request ' + request + '.';
      net.faults.disconnect = true;
      await assert.rejects((await repo()).publish({ ...change, base: pin, description }));
      assert.equal(net.receipts.length, 1);
      const writes = net.writes.length;
      const head = net.heads.get(change.head)!;
      const url = net.receipts[0].url;
      const project = { full_name: 'example/infra' };
      const created_at = '2026-12-29T00:00:00Z';
      const opened =
        provider === 'github'
          ? {
              number: 1,
              html_url: url,
              state: 'open',
              merged: false,
              changed_files: 1,
              commits: 1,
              base: { ref: 'review', repo: project },
              head: { ref: change.head, repo: project, sha: head },
              body: description,
            }
          : {
              iid: 1,
              state: 'opened',
              web_url: url,
              source_project_id: 1,
              target_project_id: 1,
              sha: head,
              source_branch: change.head,
              target_branch: 'review',
              description,
              changes_count: '1',
            };
      Object.assign(net.merged, opened, { created_at });
      const api = await repo();
      const files = change.files.map((f) => ({ path: f.path, digest: sha256(f.content) }));
      const expected = { task: 'fixture', branch: change.head, base: pin, files, request };
      const proof = await api.find!(expected);
      assert.equal(proof.head, head);
      assert.equal(proof.receipt?.url, url);
      assert.equal(proof.receipt?.request, request);
      const observe = () => api.observe!(1, change.head, files, head, proof.receipt);
      assert.equal((await observe()).observation.state, 'open');
      for (const mismatch of [
        { task: 'other' },
        { base: 'f'.repeat(40) },
        { request: '447c7684-e350-4898-a977-06a27235ebc4' },
      ])
        await assert.rejects(api.find!({ ...expected, ...mismatch }));
      net.faults.wrongDiff = true;
      await assert.rejects(observe());
      net.faults.wrongDiff = false;
      net.faults.tampered = true;
      await assert.rejects(observe());
      net.faults.tampered = false;
      net.merged.state = 'closed';
      assert.equal((await observe()).observation.state, 'closed');
      Object.assign(net.merged, {
        state: provider === 'github' ? 'closed' : 'merged',
        merged: true,
        merged_at: '2026-12-29T00:02:00Z',
        merge_commit_sha: head,
      });
      assert.equal((await observe()).observation.commit, head);
      net.merged.merge_commit_sha = 'f'.repeat(40);
      await assert.rejects(observe());
      assert.equal(net.writes.length, writes);
    },
  );
}
