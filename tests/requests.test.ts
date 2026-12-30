import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import express from 'express';
import { parse } from 'yaml';
import knex from 'knex';
import Better from 'knex/lib/dialects/better-sqlite3';
import { DatabaseSync } from 'node:sqlite';
import { releaseProfiles, supportsNativeBindings } from '../plugins/backend/src/versions';
import { prefix, resources, type Verb } from '../plugins/backend/src/access';
import { Failure, hash } from '../plugins/backend/src/contract';
import { session, libraries, type Session } from '../plugins/backend/src/libraries';
import { pathFor, sha256 } from '../plugins/backend/src/offering';
import { preloaded } from '../plugins/backend/src/preloaded';
import { openStore, journalSettings } from '../plugins/backend/src/requestStore';
import { confirm, receive, requestDetail, registerRequest } from '../plugins/backend/src/requests';
import { projection } from '../plugins/backend/src/projection';
import { router } from '../plugins/backend/src/router';
import { inlineFixture, reader } from './argo-inline-fixture';

// Exercise Knex migrations and disk transactions even under npm ci --ignore-scripts.
class Local extends Better {
  _driver() {
    return DatabaseSync;
  }
  async acquireRawConnection() {
    const db = new DatabaseSync(this.connectionSettings.filename);
    return {
      close: () => db.close(),
      prepare: (sql: string) => {
        const stmt = db.prepare(sql);
        return {
          reader: !!stmt.columns().length,
          run: (args: string[]) => stmt.run(...args),
          all: (args: string[]) => stmt.all(...args),
        };
      },
    };
  }
}
const read = (s: string) => readFileSync('examples/golden-path-085/' + s, 'utf8');
const group = 'group:default/web',
  user = 'user:default/squad';
async function fixture(
  t: TestContext,
  delivery = 'kubernetesIntent',
  failure = '',
  individual = false,
  controller = 'v0.8.5',
  engine = 'argo',
  official = false,
) {
  const dir = mkdtempSync(tmpdir() + '/al1-');
  // Explicit test opt-in only. Isolate each run from other plugins and parallel tests.
  const pg = process.env.IACSTACK_TEST_PG === '1';
  const schema = 'qa_' + randomUUID().replaceAll('-', '');
  const start = () =>
    pg
      ? knex({
          client: 'pg',
          connection: {
            host: process.env.PGHOST,
            user: process.env.PGUSER,
            database: process.env.PGDATABASE,
          },
          searchPath: [schema],
        })
      : knex({ client: Local, connection: { filename: dir + '/db' }, useNullAsDefault: true });
  let db = start();
  if (pg) await db.schema.createSchema(schema);
  t.after(async () => {
    try {
      if (pg) await db.schema.dropSchema(schema, true);
    } finally {
      await db.destroy();
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const cfg = journalSettings.parse({ tenant: 'lab', writesEnabled: true, replayDays: 90 });
  const open = () => openStore({ getClient: async () => db, migrations: { skip: false } }, cfg);
  const store = await open();
  const { s, w } = inlineFixture(),
    c = reader(s, [w]),
    original = c.call;
  c.scope.deployment.version = controller;
  c.scope.cluster = 'lab';
  c.scope.namespace = 'web';
  c.base = prefix('web');
  const actions: Verb[] = [
    'submitIntent',
    'observeIntent',
    'consume',
    'requests.readOwn',
    'requests.readGroup',
  ];
  c.grant.actions = actions;
  c.grant.user = user;
  c.grant.identity = 'portal:squad';
  let yaml = read('app-config.yaml').replaceAll('argo', engine);
  const files: Record<string, string> = {};
  const pins = new Map<string, string>();
  for (const item of parse(yaml).iacstack.catalogs[0].registry.entries) {
    const path = pathFor(item);
    let content = read(path).replace('engine: argo', 'engine: ' + engine);
    for (const [old, pin] of pins) content = content.replaceAll(old, pin);
    files[path] = content;
    const pin = sha256(content);
    pins.set(item.digest, pin);
    yaml = yaml.replaceAll(item.digest, pin);
  }
  const [config] = parse(yaml).iacstack.catalogs;
  const dest = config.destinations[0],
    direct = delivery === 'kubernetesIntent';
  const native = c.scope.deployment.native!;
  if (official) {
    assert(supportsNativeBindings(controller));
    const profile = releaseProfiles[controller];
    Object.assign(native, {
      revision: profile.revision,
      controllerSHA256: profile.controllerSHA256,
      runnerSHA256: profile.runners.opentofu,
      crdsSHA256: profile.crdsSHA256,
    });
    c.scope.deployment.image =
      'ghcr.io/iacstack/iacstack-controller@sha256:' + profile.controllerSHA256;
    dest.nativeRuntime.sourceRevision = profile.revision;
  } else if (controller === 'v0.8.7') {
    const r = JSON.parse(
      readFileSync('conformance/controller/0.8.7/aac4e1b/contract.json', 'utf8'),
    );
    native.revision = r.revision;
    native.crdsSHA256 = r.crdsSHA256;
  }
  Object.assign(dest.nativeRuntime, {
    version: controller,
    controller: native.controllerSHA256,
    runner: native.runnerSHA256,
    crds: native.crdsSHA256,
  });
  if (direct) {
    for (const k of ['host', 'owner', 'provider', 'repository', 'branch']) delete dest[k];
    Object.assign(dest, {
      delivery,
      policy: {
        exclusive: true,
        admissionVerified: true,
        review: 'preapproved',
        revision: '1'.repeat(64),
        expires: '2099-01-01T00:00:00Z',
      },
    });
  }
  const bytes = JSON.stringify({ version: 'catalog/v1', revision: 'd'.repeat(40), files });
  const file = dir + '/package.json';
  writeFileSync(file, bytes);
  config.preloaded = {
    file,
    digest: sha256(bytes),
    expires: '2099-01-01T00:00:00Z',
    reviewed: true,
  };
  config.grants = [
    {
      ...config.grants[1],
      id: 'team',
      subject: group,
      history: { own: true, group: true, groupUid: 'uid-group', direct: direct ? ['sandbox'] : [] },
    },
  ];
  const catalogs = libraries.parse([config]);
  const who = (name = user, groups = [group], verbs = actions) =>
    session({ scopes: [c.scope], catalogs }, name, new Set(verbs), new Set(groups));
  const p = who();
  const { kind, id, version, digest } = config.registry.entries.find(
    (r: { kind: string; id: string }) =>
      individual ? r.kind === 'Offering' && r.id === 'vpc' : r.kind === 'GoldenPath',
  );
  const raw = {
    catalog: 'platform',
    service: 'web',
    mode: 'consume',
    ref: { kind, id, version, digest },
    values: {},
  };
  const repo = async (scope: Parameters<typeof preloaded>[0]) =>
    scope.preloaded
      ? preloaded(scope)
      : {
          revision: async () => 'd'.repeat(40),
          read: async () => '',
          publish: async () => {
            throw Error('unexpected SCM');
          },
        };
  const preview = await confirm(store, p, raw, repo);
  const parameters = {
    confirmation: preview.confirmation,
    stamp: preview.stamp,
    payload: JSON.stringify(raw),
  };
  const b = { task: 'task1', op: direct ? 'create' : 'reserve', ...parameters };
  const action = direct ? 'intent' : 'golden';
  const task = {
    id: b.task,
    status: 'processing',
    spec: {
      parameters,
      user: { ref: user },
      templateInfo: { entityRef: 'template:default/iacstack-' + action },
      steps: [{ id: 'propose', action: 'iacstack:' + action }],
    },
  };
  const posts: string[] = [];
  c.allowed = (v) => actions.includes(v);
  c.call = async (path, method = 'GET', data) => {
    if (official && path.includes('/deployments/')) {
      const deployment = (await original(path)) as {
        spec: { template: { spec: { containers: { image: string }[] } } };
      };
      deployment.spec.template.spec.containers[0].image = c.scope.deployment.image!;
      return deployment;
    }
    if (path.endsWith('selfsubjectaccessreviews')) {
      const r = (data as { spec: { resourceAttributes: { resource: string; verb: string } } }).spec
        .resourceAttributes;
      return {
        status: {
          allowed:
            failure === 'overprivileged' ||
            (failure !== 'denied' &&
              r.resource === resources.stack &&
              ['create', 'get'].includes(r.verb)),
        },
      };
    }
    if (path.startsWith(c.base + resources.stack + '/')) {
      if (failure === 'occupied') return {};
      throw new Failure(404, 'NotFound');
    }
    if (path === c.base + resources.stack && method === 'POST') {
      const doc = structuredClone(data) as {
        metadata: { name: string };
        kind: string;
        spec: { dependsOn?: { name: string }[] };
      };
      assert.equal(doc.kind, 'IaCStack');
      for (const dep of doc.spec.dependsOn ?? []) assert.ok(posts.includes(dep.name));
      posts.push(doc.metadata.name);
      if (failure === 'lost' && posts.length === 2) throw Error('lost');
      if (failure === 'conflict') throw new Failure(409, 'Conflict');
      return {
        ...doc,
        ...(failure.startsWith('admit-')
          ? {
              spec: {
                ...doc.spec,
                suspend: failure === 'admit-suspended',
                lifecycle: { deletionPolicy: 'Retain', destroy: failure === 'admit-destroy' },
                ...(failure === 'admit-extra' ? { outputs: ['unknown'] } : {}),
              },
            }
          : {}),
        metadata: {
          ...doc.metadata,
          uid: 'uid' + posts.length,
          generation: 1,
          resourceVersion: '1',
        },
      };
    }
    return original(path, method, data);
  };
  const register = () => registerRequest(store, p, repo, task.spec.parameters);
  const send = async (refresh = async () => p) => {
    await register();
    return receive(
      store,
      refresh,
      repo,
      b,
      async () => task,
      async () => c,
    );
  };
  return {
    register,
    p,
    config,
    who,
    send,
    task,
    b,
    raw,
    repo,
    store,
    preview,
    posts,
    file,
    c,
    s,
    actions,
    database: () => db,
    restart: async () => {
      await db.destroy();
      db = start();
      return open();
    },
  };
}
test('K01 K02 L02 L04 persisted receipts, one creator, private list and timeline after restart', async (t) => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.send(), f.send()]);
  assert.equal([a, b].filter((r) => r.replay).length, 1);
  assert.equal(f.posts.length, 3);
  const store = await f.restart();
  assert.equal((await store.list(f.p, {})).total, 1);
  assert.equal((await store.lookup(f.p, a.id)).row.status, 'accepted');
  assert.equal((await store.timeline(f.p, a.id)).length, 10);
  const peer = f.who(user),
    other: Session = { ...peer, user: 'user:default/member' };
  assert.equal((await store.list(other, {})).total, 0);
  assert.equal((await store.list(other, { group })).total, 1);
  await assert.rejects(store.lookup(f.who(user, []), a.id));
  await assert.rejects(store.list(f.p, { group: 'group:default/other' }));
  const result = await requestDetail(store, f.p, a.id, f.repo, async () => f.c);
  assert.ok(result.items.every((i) => i.state === 'unknown'));
  assert.doesNotMatch(JSON.stringify(result), /portal:squad|task1|uid1|tokenFile|sourceRef/);
});
for (const revision of ['v0.8.5', 'v0.8.7']) {
  for (const change of ['defaults', 'suspended', 'destroy', 'extra']) {
    test('K02 ' + revision + ' admission ' + change, async (t) => {
      const f = await fixture(t, 'kubernetesIntent', 'admit-' + change, true, revision);
      const { id } = await f.send();
      assert.equal(f.posts.length, 1);
      const { row } = await f.store.lookup(f.p, id);
      assert.equal(row.status, change === 'defaults' ? 'accepted' : 'uncertain');
    });
  }
}
for (const failure of ['denied', 'overprivileged', 'occupied', 'conflict', 'lost'])
  test('L03 L04 ' + failure + ' stops without fallback or replay', async (t) => {
    const f = await fixture(t, 'kubernetesIntent', failure);
    const { id } = await f.send();
    assert.ok((await f.send()).replay);
    const { row, nodes } = await f.store.lookup(f.p, id);
    assert.equal(row.status, failure === 'lost' ? 'partial' : 'refused');
    assert.equal(f.posts.length, failure === 'lost' ? 2 : failure === 'conflict' ? 1 : 0);
    if (failure === 'lost')
      assert.deepEqual(nodes.map((n) => n.status).sort(), ['accepted', 'uncertain', 'unsent']);
  });
test('L01 L02 untrusted task, altered origin, invalid mode and revoked identity produce no effects', async (t) => {
  const f = await fixture(t);
  f.task.spec.steps[0].action = 'iacstack:golden';
  await assert.rejects(f.send());
  f.task.spec.steps[0].action = 'iacstack:intent';
  f.b.op = 'reserve';
  await assert.rejects(f.send());
  f.b.op = 'create';
  await assert.rejects(f.send(async () => f.who(user, [])));
  f.config.destinations[0].branch = 'main';
  assert.equal(libraries.safeParse([f.config]).success, false);
  writeFileSync(f.file, '{}');
  await assert.rejects(f.send());
  // The confirmed registration remains visible even if the worker refuses the task.
  const page = await f.store.list(f.p, {});
  assert.equal(page.total, 1);
  assert.equal(page.items[0].status, 'registered');
  assert.deepEqual(f.posts, []);
});
test('K03 K04 L05 plan is observed separately from acceptance, stale generation is unknown', async (t) => {
  const { c, s } = await fixture(t);
  assert.equal(projection(c, s, s.spec).state, 'approval');
  s.metadata.generation++;
  assert.equal(projection(c, s, s.spec).state, 'unknown');
});
test('K02 K05 L01 Git is default, HTTP history enforces current grants and no-store', async (t) => {
  const f = await fixture(t, 'git');
  assert.equal(f.preview.delivery, 'git');
  const { id } = await f.send();
  assert.equal((await f.store.lookup(f.p, id)).row.status, 'uncertain');
  const paths = f.preview.files.map((v) => v.path);
  const proof = {
    branch: 'iacstack/' + hash(paths.sort()).slice(0, 32),
    number: 1,
    head: 'a'.repeat(40),
    createdAt: new Date().toISOString(),
    files: f.preview.files.map((v) => ({ path: v.path, digest: sha256(v.content) })),
  };
  const repo = async (scope: Parameters<typeof preloaded>[0]) => ({
    ...(await f.repo(scope)),
    observe: async () => ({
      proof,
      observation: { state: 'open' as const, url: 'https://example.org' },
    }),
  });
  await receive(
    f.store,
    async () => f.p,
    repo,
    { ...f.b, op: 'finish', receipt: JSON.stringify({ proof }) },
    async () => f.task,
  );
  let current = f.p;
  const app = express().use(router(async () => current, repo, undefined, undefined, f.store));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const get = (p: string) => fetch('http://127.0.0.1:' + addr.port + '/v1/' + p);
  const response = await get('requests/' + id);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await response.json()).git, 'open');
  assert.equal((await get('fleet?area=myRequests')).status, 200);
  current = f.who(user, []);
  assert.equal((await get('requests/' + id)).status, 404);
  assert.equal((await get('requests/' + id + '/timeline')).status, 404);
  assert.equal((await get('requests')).status, 403);
});
test('K03 K04 accepted decisions require matching plan, node, digest, attempt and delivery', () => {
  const { s, w } = inlineFixture(),
    c = reader(s, [w]),
    x = s.status.execution!,
    g = x.approval!;
  s.status.conditions[0].type = 'Reconciling';
  x.approvalState = 'Accepted';
  const record = {
    recordName: g.recordName,
    recordUID: 'decision1',
    planID: g.planID,
    nodeID: g.nodeID,
    workflowUID: g.workflowUID,
    reviewDigest: g.preview?.sha256,
    decision: 'Reject',
  };
  x.acceptedApproval = record;
  assert.equal(projection(c, s, s.spec).approval, 'Decision accepted');
  g.pending = false;
  x.approvalState = 'Delivered';
  assert.equal(projection(c, s, s.spec).approval, 'Rejected');
  record.decision = 'Approve';
  assert.equal(projection(c, s, s.spec).approval, 'Approved');
  record.planID = hash(['changed', g.planID]);
  assert.equal(projection(c, s, s.spec).approval, undefined);
  s.status.conditions[0].type = 'Ready';
  assert.equal(projection(c, s, s.spec).state, 'unknown');
});
test('K02 K04 group reader has no submission rights and a former requester cannot review own stack', async (t) => {
  const f = await fixture(t);
  const { id } = await f.send();
  const peer = f.who('user:default/peer', [group], ['requests.readGroup']);
  assert.equal(peer.libraries?.length, 0);
  assert.equal((await f.store.list(peer, { group })).total, 1);
  await assert.rejects(confirm(f.store, peer, f.raw, f.repo));
  await assert.rejects(f.store.independent(user, 'lab', 'web', f.posts[0]));
  await f.store.independent(peer.user, 'lab', 'web', f.posts[0]);
  await assert.rejects(f.store.lookup(f.who(peer.user, [], ['requests.readGroup']), id));
});
test('K02 membership and immutable Catalog identity, explicit grant selection and revocation', async (t) => {
  const f = await fixture(t);
  const { verifyGroups } = await import('../plugins/backend/src/index');
  const { ConfigReader } = await import('@backstage/config');
  const { readSettings } = await import('../plugins/backend/src/libraries');
  const second = 'group:default/research';
  f.config.grants.push({
    ...f.config.grants[0],
    subject: second,
    id: 'research',
    history: { ...f.config.grants[0].history, groupUid: 'uid2' },
  });
  const groups = new Set([group, second]);
  const settings = () =>
    readSettings(new ConfigReader({ iacstack: { catalogs: [f.config], scopes: [f.c.scope] } }));
  const login = () => session(settings(), user, new Set(f.actions), groups);
  assert.throws(login);
  f.config.scopedGrants = true;
  const multi = login();
  assert.equal(multi.libraries?.length, 2);
  await assert.rejects(confirm(f.store, multi, f.raw, f.repo));
  const b = await confirm(
    f.store,
    multi,
    { ...f.raw, catalog: multi.libraries?.[1].selector },
    f.repo,
  );
  assert.equal(b.owner, second);
  const read = async (namespace: string, name: string) => ({
    kind: 'Group',
    metadata: { name, namespace, uid: name === 'web' ? 'uid-group' : 'uid2' },
    relations: [{ type: 'hasMember', targetRef: user }],
  });
  await verifyGroups(settings(), user, groups, read);
  await assert.rejects(
    verifyGroups(settings(), user, groups, async (ns, name) => ({
      ...(await read(ns, name)),
      relations: [],
    })),
  );
  f.config.grants[0].history.groupUid = 'recreated';
  await assert.rejects(verifyGroups(settings(), user, groups, read));
});
test('L04 a second ticket and policy change never reissue claimed names', async (t) => {
  const f = await fixture(t);
  await f.send();
  const q = await confirm(f.store, f.p, f.raw, f.repo);
  f.task.id = f.b.task = 'second';
  f.task.spec.parameters.confirmation = f.b.confirmation = q.confirmation;
  await assert.rejects(f.send());
  assert.equal(f.posts.length, 3);
  f.p.libraries![0].config.destinations[0].policy!.revision = '2'.repeat(64);
  await assert.rejects(f.send());
  assert.equal(f.posts.length, 3);
});
test('K01 K03 direct reads bind to creation UID. Changed subjects and filters invalidate cursors', async (t) => {
  const f = await fixture(t);
  const { id } = await f.send();
  const original = f.c.call;
  const name = f.posts[0];
  const stack = structuredClone(f.s);
  Object.assign(stack.metadata, { name, namespace: 'web', uid: 'uid1' });
  const x = stack.status.execution!;
  Object.assign(x.intent!, { stack: name, namespace: 'web', uid: 'uid1' });
  Object.assign(x.reviewBinding as object, { stackUID: 'uid1' });
  x.approval!.recordName =
    'approval-' + hash(['uid1', x.workflowUID, x.approval!.nodeID, x.approval!.planID]);
  f.c.call = async (path, ...args) =>
    path === f.c.base + resources.stack + '/' + name ? stack : original(path, ...args);
  const detail = async () =>
    (await requestDetail(f.store, f.p, id, f.repo, async () => f.c)).items.find(
      (v) => v.name === name,
    );
  assert.equal((await detail())?.state, 'approval');
  stack.metadata.uid = 'replacement';
  assert.equal((await detail())?.state, 'unknown');
  const raw = { ...f.raw, service: 'new' };
  const q = await confirm(f.store, f.p, raw, f.repo);
  f.task.id = f.b.task = 'second';
  Object.assign(f.b, {
    payload: JSON.stringify(raw),
    confirmation: q.confirmation,
    stamp: q.stamp,
  });
  Object.assign(f.task.spec.parameters, {
    payload: f.b.payload,
    confirmation: q.confirmation,
    stamp: q.stamp,
  });
  await f.send();
  const { cursor, total } = await f.store.list(f.p, { limit: 1 });
  assert.equal(total, 2);
  assert.ok(cursor);
  assert.equal((await f.store.list(f.p, { limit: 1, cursor })).items.length, 1);
  await assert.rejects(f.store.list(f.p, { limit: 1, cursor, destination: 'sandbox' }));
  await assert.rejects(f.store.list(f.who('user:default/peer'), { limit: 1, cursor, group }));
});
test('K03 a declared dependency alone never proves blocking or success', () => {
  const { s, w } = inlineFixture(),
    c = reader(s, [w]),
    condition = s.status.conditions[0];
  condition.type = 'ReconcilePending';
  assert.equal(projection(c, s, s.spec).state, 'pending');
  condition.reason = 'DependencyBlocked';
  assert.equal(projection(c, s, s.spec).state, 'Waiting for dependency');
  Object.assign(condition, { type: 'Ready', reason: 'Verified' });
  const x = s.status.execution!;
  Object.assign(x, {
    phase: 'Succeeded',
    reason: 'Verified',
    result: 'Ready',
    finishedAt: new Date().toISOString(),
    closure: 'Unknown',
  });
  assert.equal(projection(c, s, s.spec).state, 'unknown');
  x.closure = 'Confirmed';
  assert.equal(projection(c, s, s.spec).state, 'Verified');
});

for (const mode of ['git', 'kubernetesIntent'])
  for (const individual of [true, false]) {
    test(
      'QA-01 reopen ' +
        mode +
        (individual ? ' individual' : ' composite') +
        ' with scoped list, detail and timeline',
      async (t) => {
        const f = await fixture(t, mode, '', individual);
        const { id } = await f.send();
        const store = await f.restart();
        const count = await f
          .database()('iacstack_events')
          .where({ request: id })
          .count({ n: 'seq' })
          .first();
        assert.equal(Number(count?.n), mode === 'git' ? 3 : individual ? 6 : 10);
        let current = f.who(user, [group], ['requests.readOwn', 'requests.readGroup', 'consume']);
        const app = express().use(
          '/api/iacstack',
          router(async () => current, f.repo, undefined, undefined, store),
        );
        const server = app.listen(0, '127.0.0.1');
        t.after(() => {
          server.close();
        });
        await once(server, 'listening');
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        const get = async (suffix: string, status = 200) => {
          const res = await fetch(
            'http://127.0.0.1:' + addr.port + '/api/iacstack/v1/requests' + suffix,
          );
          assert.equal(res.status, status, suffix);
          assert.equal(res.headers.get('cache-control'), 'private, no-store');
          return res.json();
        };
        const timeline = '/' + id + '/timeline';
        assert.equal((await get('')).items[0].id, id);
        assert.equal((await get('/' + id)).items.length, individual ? 1 : 3);
        assert.equal((await get(timeline)).length, Number(count?.n));
        current = f.who('user:default/peer', [group], ['requests.readGroup']);
        assert.equal((await get('')).total, 0);
        assert.equal((await get('?group=' + encodeURIComponent(group))).total, 1);
        assert.equal((await get('/' + id)).id, id);
        assert.equal((await get(timeline)).length, Number(count?.n));
        current = f.who(user, []);
        await get('', 403);
        await get('/' + id, 404);
        await get(timeline, 404);
        current = f.p;
        for (const cursor of ['0', '-1', '1.5', 'bad', '9007199254740992', '1&before=2'])
          await get(timeline + '?before=' + cursor, 400);
        const events = f.database()('iacstack_events').where({ request: id });
        await events.clone().delete();
        const seq = async (before?: number) =>
          (await get(timeline + (before === undefined ? '' : '?before=' + before))).map(
            (e: { seq: number }) => e.seq,
          );
        assert.deepEqual(await seq(), []);
        const max = 2147483647;
        const rows = Array.from({ length: 51 }, (_, i) => ({
          request: id,
          seq: max - i,
          status: 'received',
          at: new Date().toISOString(),
        }));
        const insert = (start: number, end: number) =>
          f.database()('iacstack_events').insert(rows.slice(start, end));
        await insert(0, 1);
        assert.deepEqual(await seq(), [max]);
        assert.deepEqual(await seq(max), []);
        assert.deepEqual(await seq(max + 1), [max]);
        assert.deepEqual(await seq(Number.MAX_SAFE_INTEGER), [max]);
        await insert(1, 50);
        const first = await seq();
        assert.equal(first.length, 50);
        await insert(50, 51);
        assert.deepEqual(await seq(), first);
        const last = await seq(first.at(-1));
        assert.deepEqual(
          [...first, ...last],
          rows.map((r) => r.seq),
        );
        assert.deepEqual(await seq(last.at(-1)), []);
        if (f.database().client.dialect === 'sqlite3') {
          // SQLite rowids need not stop at the PostgreSQL serial limit.
          await f
            .database()('iacstack_events')
            .insert({ ...rows[0], seq: max + 1 });
          assert.equal((await seq())[0], max + 1);
          assert.equal((await seq(max + 2))[0], max + 1);
          assert.equal((await seq(max + 1))[0], max);
        }
      },
    );
  }
for (const official of [false, true])
  for (const version of ['v0.8.5', 'v0.8.7'])
    for (const engine of ['argo', 'tekton'])
      for (const mode of ['git', 'kubernetesIntent'])
        for (const individual of [false, true]) {
          test(
            [
              'INT-087',
              official ? 'release' : 'development',
              version,
              engine,
              mode,
              individual ? 'individual' : 'composite',
            ].join(' '),
            async (t) => {
              const f = await fixture(t, mode, '', individual, version, engine, official);
              const count = individual ? 1 : 3;
              assert.equal(f.preview.files.length, count);
              for (const file of f.preview.files) {
                const doc = parse(file.content);
                assert.equal(doc.apiVersion, 'iacstack.io/v1alpha1');
                assert.ok(doc.spec.workflowRef.name);
                assert.ok(!('pipelineRef' in doc.spec));
                assert.ok(doc.spec.sourceRef.path && doc.spec.sourceRef.path !== '.');
              }
              const { id } = await f.send();
              assert.equal(f.posts.length, mode === 'git' ? 0 : count);
              assert.equal(
                (await f.store.lookup(f.p, id)).row.status,
                mode === 'git' ? 'uncertain' : 'accepted',
              );
            },
          );
        }
test('official destinations require the released source independently of the attestation', async (t) => {
  for (const version of Object.keys(releaseProfiles))
    for (const mode of ['git', 'kubernetesIntent']) {
      const f = await fixture(t, mode, '', false, version, 'argo', true);
      const profile = f.p.libraries![0].config.destinations[0].nativeRuntime!;
      assert.equal(profile.revision.length, 64);
      assert.equal(profile.sourceRevision!.length, 40);
      delete profile.sourceRevision;
      await assert.rejects(confirm(f.store, f.p, f.raw, f.repo));
      assert.deepEqual(f.posts, []);
    }
});
test('INT-087 refuses a stale CRD pin on Git and direct before submitting', async (t) => {
  for (const mode of ['git', 'kubernetesIntent']) {
    const f = await fixture(t, mode, '', false, 'v0.8.7');
    f.p.libraries![0].config.destinations[0].nativeRuntime!.crds = '0'.repeat(64);
    await assert.rejects(confirm(f.store, f.p, f.raw, f.repo));
    assert.deepEqual(f.posts, []);
  }
});
test('INT-087 binds direct settings to the same version and stops before POST without beta', async (t) => {
  const { ConfigReader } = await import('@backstage/config');
  const { readSettings } = await import('../plugins/backend/src/libraries');
  const f = await fixture(t, 'kubernetesIntent', '', false, 'v0.8.7', 'tekton');
  const settings = () =>
    readSettings(new ConfigReader({ iacstack: { catalogs: [f.config], scopes: [f.c.scope] } }));
  assert.doesNotThrow(settings);
  f.c.scope.deployment.version = 'v0.8.5';
  assert.throws(settings);
  f.c.scope.deployment.version = 'v0.8.7';
  const call = f.c.call;
  let attempts = 0;
  f.c.call = async (path, method, data) => {
    if (path === '/apis/iacstack.io/v1beta1') {
      attempts++;
      throw new Failure(403, 'Forbidden');
    }
    return call(path, method, data);
  };
  const result = await f.send();
  assert.ok(attempts > 0);
  assert.equal(result.stopped, true);
  assert.deepEqual(f.posts, []);
});

test('register once before dispatch, verify task under the initiating user, refresh a single child', async (t) => {
  const f = await fixture(t, 'git');
  let p = f.p;
  const app = express().use(
    router(
      async () => p,
      f.repo,
      undefined,
      undefined,
      f.store,
      async () => f.task,
    ),
  );
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const req = (suffix: string, body?: unknown, header = true) =>
    fetch(
      'http://127.0.0.1:' + addr.port + '/v1/requests' + suffix,
      body
        ? {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...(header ? { 'x-iacstack-action': 'confirm' } : {}),
            },
            body: JSON.stringify(body),
          }
        : {},
    );
  const input = f.task.spec.parameters;
  await assert.rejects(
    receive(
      f.store,
      async () => p,
      f.repo,
      f.b,
      async () => f.task,
    ),
  );
  assert.equal((await req('', input, false)).status, 400);
  const first = await req('', input);
  assert.equal(first.status, 201);
  const id = input.confirmation;
  assert.deepEqual(await first.json(), { id, state: 'registered', dispatchAllowed: true });
  assert.deepEqual(await (await req('', input)).json(), {
    id,
    state: 'registered',
    dispatchAllowed: false,
  });
  const path = '/' + id;
  assert.equal((await req(path + '/task', { task: 'fake' })).status, 400);
  assert.equal((await req(path + '/task', { task: f.task.id })).status, 200);
  const r = await (await req(path)).json();
  assert.equal(r.task, f.task.id);
  assert.equal(r.status, 'queued');
  const child = r.items[0].handle;
  assert.notEqual(child, r.items[0].name);
  assert.equal((await req(path + '/progress?child=' + r.items[0].name)).status, 404);
  assert.deepEqual((await (await req(path + '/progress?child=' + child)).json()).items, [
    r.items[0],
  ]);
  assert.equal((await req(path + '/progress?child=other')).status, 404);
  p = { ...f.p, user: 'user:default/peer' };
  assert.equal((await (await req(path)).json()).task, undefined);
  assert.equal((await req(path + '/task', { task: f.task.id })).status, 403);
  p = f.who(user, []);
  assert.equal((await req(path + '/progress?child=' + child)).status, 404);
  assert.equal(f.posts.length, 0);
});
test('maintenance is tenant-bound and preserves uncertain or recent orders across both windows', async (t) => {
  const f = await fixture(t, 'kubernetesIntent', 'occupied');
  const { id } = await f.send();
  const db = f.database();
  const orders = () => db('iacstack_orders').where({ id });
  const stamp = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
  f.store.config.retentionDays = 10;
  await orders().update({ closed: stamp(20) });
  assert.equal((await f.store.purge()).closed, 0);
  await orders().update({ closed: stamp(100), status: 'uncertain' });
  assert.equal((await f.store.purge()).closed, 0);
  await orders().update({ status: 'refused' });
  const other = await openStore(
    { getClient: async () => db, migrations: { skip: true } },
    { ...f.store.config, tenant: 'other' },
  );
  await assert.rejects(other.lookup(f.p, id));
  assert.equal((await other.purge()).closed, 0);
  assert.equal((await f.store.purge()).closed, 1);
  assert.equal((await f.store.list(f.p, {})).total, 0);
  assert.equal((await db('iacstack_events').where({ request: id })).length, 0);
  assert.equal((await db('iacstack_children').where({ request: id })).length, 0);
});
test('lost publisher response uses the original base, files and task without writing', async (t) => {
  const f = await fixture(t, 'git');
  const { id } = await f.send();
  let calls = 0;
  const files = f.preview.files.map((file) => ({ path: file.path, digest: sha256(file.content) }));
  const proof = {
    number: 1,
    branch: 'iacstack/' + hash(files.map((i) => i.path).sort()).slice(0, 32),
    head: 'a'.repeat(40),
    createdAt: new Date().toISOString(),
    files,
    receipt: {
      version: 'v1' as const,
      binding: 'b'.repeat(64),
      repository: 'https://example.org/team/infra',
      target: 'main',
      base: 'd'.repeat(40),
      task: f.task.id,
      request: id,
      url: 'https://example.org/team/infra/pull/1',
    },
  };
  const repo = async (scope: Parameters<typeof f.repo>[0]) => ({
    ...(await f.repo(scope)),
    find: async () => {
      calls++;
      return proof;
    },
    observe: async () => ({
      proof,
      observation: { state: 'open' as const, url: proof.receipt.url },
    }),
  });
  const before = await f.store.timeline(f.p, id);
  const read = () => requestDetail(f.store, f.p, id, repo);
  assert.equal((await read()).git, 'open');
  proof.receipt.task = 'another';
  assert.equal((await read()).git, 'unknown');
  assert.equal(calls, 2);
  assert.deepEqual(await f.store.timeline(f.p, id), before);
});

test('host closure fences delayed dispatches and can never release a worker claim', async (t) => {
  const f = await fixture(t, 'git');
  const { id } = await f.register();
  await f.store.closeUndispatched(id, 'f'.repeat(64));
  assert.equal((await f.store.lookup(f.p, id)).row.status, 'refused');
  await assert.rejects(
    receive(
      f.store,
      async () => f.p,
      f.repo,
      f.b,
      async () => f.task,
    ),
  );
  assert.equal((await f.register()).dispatchAllowed, false);
  const next = await confirm(f.store, f.p, f.raw, f.repo);
  f.task.spec.parameters.confirmation = f.b.confirmation = next.confirmation;
  const second = await f.send();
  assert.equal(second.replay, false);
  await assert.rejects(f.store.closeUndispatched(second.id, 'd'.repeat(64)));
  assert.equal((await f.store.lookup(f.p, second.id)).row.status, 'uncertain');
});
test('migration 002 retains 001 identity and events, skip requires the complete schema', async (t) => {
  const f = await fixture(t);
  const { id } = await f.send();
  const old = await f.store.lookup(f.p, id);
  const db = f.database();
  // Reproduce the 001 shape in this isolated test database with an existing order.
  await db.schema.dropTable('iacstack_dispatch');
  await db.schema.dropTable('iacstack_path_claims');
  await db.schema.alterTable('iacstack_confirmations', (t) => t.dropColumn('tenant'));
  await db.schema.alterTable('iacstack_orders', (t) => t.dropColumn('base'));
  await db('iacstack_migrations').where({ name: '002_order_dispatch' }).delete();
  const before = await f.store.timeline(f.p, id);
  await assert.rejects(
    openStore({ getClient: async () => db, migrations: { skip: true } }, f.store.config),
    /MigrationRequired/,
  );
  const migrated = await f.restart();
  const { row, nodes } = await migrated.lookup(f.p, id);
  assert.equal(row.actor, old.row.actor);
  assert.equal(row.task, old.row.task);
  assert.deepEqual(nodes, old.nodes);
  assert.deepEqual(await migrated.timeline(f.p, id), before);
  await assert.rejects(migrated.independent(user, 'lab', 'web', nodes[0].name));
});
