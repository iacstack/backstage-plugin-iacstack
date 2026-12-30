import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import express from 'express';
import { router } from '../plugins/backend/src/router';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { ConfigReader } from '@backstage/config';
import {
  libraries,
  verifiedOwnership,
  session,
  describe,
  readSettings,
  Session,
} from '../plugins/backend/src/libraries';
import { libraryPreview, libraryView, search, details } from '../plugins/backend/src/catalog';
import {
  keyOf,
  sha256,
  pathFor,
  Definition,
  checkedJson,
  schema,
} from '../plugins/backend/src/offering';
import { Repository } from '../plugins/backend/src/scm';
import { encodeV1Alpha1 } from '../plugins/backend/src/wire';

const git = {
  host: 'github.com',
  provider: 'github',
  owner: 'example',
  repository: 'products',
  branch: 'main',
};
const source = {
  repository: 'https://github.com/example/modules',
  path: 'modules/mail',
  revision: 'a'.repeat(40),
  workflow: 'mail',
};
const empty = {
  type: 'object' as const,
  properties: {},
  required: [],
  additionalProperties: false as const,
};
const meta = {
  id: 'mail',
  version: 'v1',
  title: 'Mail',
  apiVersion: 'portal.iacstack.io/v1alpha2' as const,
};
const offering: Definition = {
  ...meta,
  kind: 'Offering',
  source,
  schema: {
    ...empty,
    properties: {
      owner: { type: 'string' },
      namespace: { type: 'string' },
      enabled: { type: 'boolean', default: false },
      shards: { type: 'integer', minimum: 0, maximum: 4, default: 0 },
      project: { type: 'string', pattern: '^[a-z]+$' },
    },
    required: ['owner', 'project'],
  },
  contexts: { owner: 'department' },
};
const refOf = (d: Definition) => ({
  kind: d.kind,
  id: d.id,
  version: d.version,
  digest: sha256(stringify(d)),
});
const path: Definition = {
  ...meta,
  id: 'inbox',
  title: 'Inbox',
  kind: 'GoldenPath',
  namePattern: '{context.department}-{instance}-{node}',
  displayPattern: '{id} {instance} {node}',
  shared: empty,
  stacks: [
    {
      name: 'queue',
      dependsOn: [],
      offering: { ...refOf(offering), kind: 'Offering' },
      parameters: {
        owner: { context: 'department' },
        namespace: { expose: true },
        enabled: { useDefault: true },
        shards: { expose: true },
        project: { expose: true },
      },
    },
  ],
};
const grant = (team: string) => ({
  subject: 'group:default/' + team,
  groupUid: 'uid-' + team,
  mode: 'consume',
  destinations: [team],
});
const catalogs = [
  {
    id: 'platform',
    source: git,
    module: source.repository,
    samples: { department: 'example' },
    registry: {
      bindings: [source],
      entries: [offering, path].map((d) => ({
        ...refOf(d),
        title: d.title,
        commit: 'b'.repeat(40),
        ...(d.kind === 'GoldenPath' ? { requires: [refOf(offering)] } : {}),
      })),
    },
    destinations: ['payment', 'orders'].map((id) => ({
      ...git,
      id,
      cluster: 'local',
      namespace: id + '-prd',
      root: 'infra/apps',
      repository: id + '-infra',
      context: { department: id },
    })),
    grants: [
      { subject: 'user:default/designer', mode: 'design' },
      grant('payment'),
      grant('orders'),
    ],
  },
];
function lab() {
  const settings = readSettings(new ConfigReader({ iacstack: { catalogs } }));
  const actor = (id: string) =>
    session(
      settings,
      'user:default/' + id,
      new Set(['design', 'consume']),
      new Set(['group:default/' + id]),
    );
  const files = new Map([offering, path].map((d) => [pathFor(d), stringify(d)]));
  const writes: string[] = [];
  const heads = { source: 'b'.repeat(40), target: 'c'.repeat(40) };
  const repo: Repository = async (scope) => ({
    resolveRelease: async () => source.revision,
    revision: async () => (scope.purpose === 'design' ? heads.source : heads.target),
    read: async (file) => {
      assert.equal(scope.catalog?.repository, 'products');
      return files.get(file)!;
    },
    publish: async (c) => {
      writes.push(scope.catalog!.repository);
      assert.equal(c.base, scope.purpose === 'consume' ? heads.target : heads.source);
      return 'https://github.com/example/review/pull/1';
    },
  });
  return {
    repo,
    writes,
    settings,
    files,
    heads,
    author: actor('designer'),
    payment: actor('payment'),
    orders: actor('orders'),
  };
}
const order = {
  catalog: 'platform',
  mode: 'consume',
  service: 'digest',
  ref: refOf(path),
  values: { 'queue.project': 'tools' },
};
const draft = {
  catalog: 'platform',
  mode: 'design',
  definition: { ...offering, id: 'new', contexts: undefined, schema: empty },
};
async function preview(who: Session, input: unknown, repo: Repository) {
  const p = await libraryPreview(who, input, repo);
  assert('stamp' in p);
  return p;
}
test('central Studio needs no deployment, K8s credentials or organizational metadata', async () => {
  const { author, repo, writes, payment } = lab();
  assert.deepEqual(author.access, []);
  assert(!JSON.stringify(describe(author.libraries![0])).includes('orders'));
  const p = await preview(author, draft, repo);
  assert.equal(p.files[0].path, 'offerings/new/v1.yaml');
  const simulation = await libraryPreview(
    author,
    { ...draft, values: {}, service: 'unit' },
    repo,
    true,
  );
  assert('files' in simulation);
  assert.deepEqual(parse(simulation.files[0].content).spec.inputs, {});
  assert.deepEqual(writes, []);
  await assert.rejects(preview(payment, draft, repo));
  await assert.rejects(preview(author, { ...draft, destination: 'orders' }, repo));
  await libraryPreview(author, draft, repo, false, { stamp: p.stamp, task: 'one' });
  assert.deepEqual(writes, ['products']);
});
test('one immutable path resolves two protected repositories with context, defaults and isolated stack identity', async () => {
  const { payment, orders, repo, writes } = lab();
  for (const [who, id] of [
    [payment, 'payment'],
    [orders, 'orders'],
  ] as const) {
    const payload = { ...order, values: { ...order.values, 'queue.namespace': 'untrusted' } };
    const p = await preview(who, payload, repo);
    const d = parse(p.files[0].content);
    assert.equal(d.metadata.namespace, id + '-prd');
    assert.equal(d.metadata.name, id + '-digest-queue');
    assert.equal(d.metadata.annotations['portal.iacstack.io/display-name'], 'inbox digest queue');
    assert.equal(p.files[0].path, 'infra/apps/local/' + id + '-prd/' + d.metadata.name + '.yaml');
    assert.deepEqual(d.spec.inputs, {
      owner: id,
      namespace: 'untrusted',
      project: 'tools',
      enabled: 'false',
      shards: '0',
    });
    await libraryPreview(who, payload, repo, false, { stamp: p.stamp, task: 'request-' + id });
  }
  assert.deepEqual(writes, ['payment-infra', 'orders-infra']);
  const single = await preview(
    payment,
    { ...order, ref: refOf(offering), values: { 'instance.project': 'tools' } },
    repo,
  );
  assert.equal(parse(single.files[0].content).spec.inputs.owner, 'payment');
});
test('authorization precedes facets and child reads, direct URL grants and group ambiguity fail closed', async () => {
  const { settings, payment, repo } = lab();
  const access = payment.libraries![0],
    view = libraryView(access);
  assert(!JSON.stringify(describe(access)).includes('orders'));
  assert.equal(search(view, { q: 'mail' }).total, 1);
  assert.deepEqual(search(view, {}).facets.tag, []);
  access.grant.catalogVersions = [keyOf(path)];
  assert.equal(search(libraryView(access), {}).total, 0);
  await assert.rejects(details(libraryView(access), refOf(path), await repo({})));
  const user = 'user:default/member';
  assert.equal(
    session(settings, user, new Set(), new Set(['group:default/payment'])).libraries?.length,
    0,
  );
  assert.throws(() =>
    session(
      settings,
      user,
      new Set(['consume']),
      new Set(['group:default/payment', 'group:default/orders']),
    ),
  );
  assert.throws(() =>
    session(
      settings,
      'user:default/designer',
      new Set(['design']),
      new Set(['group:default/payment']),
    ),
  );
});
test('reject foreign destination, forged scope, invalid schema values, objects and arrays before publication', async () => {
  const { payment, repo, writes } = lab();
  for (const bad of [
    { catalog: 'other' },
    { destination: 'orders' },
    { namespace: 'other' },
    { cluster: 'outside' },
    { context: {} },
    { service: '../outside' },
    { values: {} },
    ...[
      { 'queue.owner': 'orders' },
      { 'queue.shards': 5 },
      { 'queue.shards': [] },
      { 'queue.shards': {} },
      { 'queue.shards': '4' },
      { 'queue.project': 'NO' },
      { 'queue.enabled': 'true' },
    ].map((v) => ({ values: { ...order.values, ...v } })),
  ])
    await assert.rejects(preview(payment, { ...order, ...bad }, repo));
  payment.libraries![0].config.destinations[0].context = {};
  await assert.rejects(preview(payment, order, repo));
  assert.deepEqual(writes, []);
  for (const root of [
    'infra/../x',
    'infra/a%2fb',
    'infra\\abc',
    'offerings',
    'infra//x',
    'infra/α',
  ])
    assert.throws(() =>
      libraries.parse([
        { ...catalogs[0], destinations: catalogs[0].destinations.map((d) => ({ ...d, root })) },
      ]),
    );
});
test('changed catalog, destination, context, actor, pin or child invalidates a previous review', async () => {
  for (const change of ['catalog', 'destination', 'context', 'actor', 'pin', 'child']) {
    const { repo, payment, orders, writes, heads, files } = lab();
    const { stamp } = await preview(payment, order, repo);
    if (change === 'catalog') heads.source = 'd'.repeat(40);
    if (change === 'destination') heads.target = 'e'.repeat(40);
    if (change === 'context')
      payment.libraries![0].config.destinations[0].context.department = 'other';
    if (change === 'pin') payment.libraries![0].config.registry.entries[0].digest = '0'.repeat(64);
    if (change === 'child') files.set(pathFor(offering), 'changed');
    await assert.rejects(
      libraryPreview(change === 'actor' ? orders : payment, order, repo, false, {
        stamp,
        task: 'two',
      }),
    );
    assert.deepEqual(writes, []);
  }
});
test('schema keys cannot execute code, disclose secrets or change the wire contract', () => {
  for (const key of ['owner', 'environment', 'service', 'team', 'namespace', 'cluster'])
    schema.parse({ ...empty, properties: { [key]: { type: 'string' } } });
  for (const key of [
    'constructor',
    'prototype',
    'command',
    'shell',
    'script',
    'password',
    'private_key',
    'token',
  ])
    assert.throws(() => schema.parse({ ...empty, properties: { [key]: { type: 'string' } } }));
  assert.throws(() => checkedJson('{"__proto__":{}}'));
  assert.deepEqual(encodeV1Alpha1({ count: 0, active: false, label: 'ok' }), {
    count: '0',
    active: 'false',
    label: 'ok',
  });
  for (const v of [[], {}, null, 1.2, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => encodeV1Alpha1({ key: v as never }));
});

test('ownership must resolve to the initiating user when any catalog grants are group based', () => {
  const { settings } = lab();
  const user = 'user:default/member';
  assert.throws(() => verifiedOwnership(settings, user));
  assert.throws(() =>
    verifiedOwnership(settings, user, {
      userEntityRef: 'user:default/other',
      ownershipEntityRefs: ['group:default/orders'],
    }),
  );
  const groups = verifiedOwnership(settings, user, {
    userEntityRef: user,
    ownershipEntityRefs: ['group:default/payment'],
  });
  assert.equal(session(settings, user, new Set(['consume']), groups).libraries?.length, 1);
  assert.throws(() => session(settings, 'user:default/guest', new Set(['consume']), groups));
});
test('explicit destination required for multiple grants and names validated before proposing', async () => {
  const { payment, repo, author, writes } = lab();
  payment.libraries![0].grant.destinations.push('orders');
  await assert.rejects(preview(payment, order, repo));
  const selected = await preview(payment, { ...order, destination: 'orders' }, repo);
  assert.equal(selected.files[0].name, 'orders-digest-queue');
  const one = path.stacks[0];
  const definition = {
    ...path,
    id: 'second',
    stacks: [one, { ...one, name: 'second', dependsOn: ['queue'] }],
  };
  for (const namePattern of [
    '{instance}',
    '{context.missing}-{node}',
    '../{node}',
    '{node}-',
    '{eval(x)}',
    '{node}' + 'x'.repeat(64),
  ]) {
    await assert.rejects(
      preview(author, { ...draft, definition: { ...definition, namePattern } }, repo),
    );
  }
  const ok = await preview(author, { ...draft, definition }, repo);
  assert.equal(ok.files.length, 1);
  const injected = { ...one, parameters: { ...one.parameters, owner: { expose: true } } };
  await assert.rejects(
    preview(author, { ...draft, definition: { ...definition, stacks: [injected] } }, repo),
  );
  assert.deepEqual(writes, []);
});
test('bound values are never editable and optional module keys do not route proposals', async () => {
  const { author, repo } = lab();
  const keys = ['owner', 'service', 'environment', 'namespace', 'cluster', 'team', 'region_code'];
  const schema = {
    ...empty,
    properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])),
  };
  const request = { ...draft, definition: { ...draft.definition, schema }, service: 'order' };
  const r = await libraryPreview(
    author,
    { ...request, values: Object.fromEntries(keys.map((k) => ['instance.' + k, 'arbitrary'])) },
    repo,
    true,
  );
  assert('files' in r);
  const yaml = parse(r.files[0].content);
  assert.equal(yaml.metadata.namespace, 'example');
  assert.equal(yaml.metadata.name, 'order');
  assert.deepEqual(yaml.spec.inputs, Object.fromEntries(keys.map((k) => [k, 'arbitrary'])));
  const none = await libraryPreview(author, { ...request, values: {} }, repo, true);
  assert('files' in none);
  assert.deepEqual(parse(none.files[0].content).spec.inputs, {});
});

test('documented overlay and HTTP entry point work without a cluster and reject cross-area calls', async (t) => {
  const config = readSettings(
    new ConfigReader(parse(readFileSync('examples/central-catalog.yaml', 'utf8'))),
  );
  assert.deepEqual(config.scopes, []);
  const designer = session(config, 'user:default/designer', new Set(['design']), new Set());
  const { repo, payment } = lab();
  let principal = designer;
  const app = express();
  app.use(router(async () => principal, repo));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const get = async (path: string, body?: unknown) =>
    fetch(
      'http://127.0.0.1:' + address.port + '/v1/' + path,
      body
        ? {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-iacstack-action': 'confirm' },
            body: JSON.stringify(body),
          }
        : {},
    );
  const menu = await (await get('fleet')).json();
  assert.deepEqual(menu.areas, ['studio']);
  assert.deepEqual(menu.groups, []);
  assert(!JSON.stringify(menu).includes('payment-prd'));
  for (const area of ['review', 'catalog', 'operations'])
    assert.equal((await get('fleet?area=' + area)).status, 403);
  assert.equal((await get('libraries/platform/bindings')).status, 200);
  principal = payment;
  const visible = await (await get('fleet?area=catalog')).json();
  assert.deepEqual(visible.areas, ['catalog']);
  assert(!JSON.stringify(visible).includes('orders'));
  assert.equal((await get('libraries/platform/bindings')).status, 403);
  assert.equal((await get('libraries/other/search')).status, 403);
  assert.equal((await get('catalog/preview', { ...order, destination: 'orders' })).status, 403);
  assert.equal((await get('catalog/preview', order)).status, 200);
});

test('native destination pins gate typed YAML, source and independent submission', async () => {
  const { repo, files, writes } = lab();
  const def = {
    ...offering,
    version: 'v2',
    apiVersion: 'portal.iacstack.io/v1alpha3',
    wireProfile: 'native-json-v1',
    allowedOverrides: { enabled: { enum: [false, true] } },
    source: {
      ...source,
      repository: 'https://github.com/example/playbooks',
      path: 'playbooks/nginx',
      release: 'v1',
      engine: 'argo',
    },
    schema: {
      ...empty,
      properties: {
        enabled: { type: 'boolean' },
        label: { type: 'string' },
        replicas: { type: 'integer' },
        tags: { type: 'object', enum: [{ team: 'payments' }] },
        ports: { type: 'array', enum: [[443, 8443]] },
      },
    },
    contexts: {},
    lifecycle: { deletionPolicy: 'Retain' },
    reconciliation: { mode: 'Continuous', driftCheckInterval: '6h', driftCheckMode: 'ReadOnly' },
  } as Definition;
  const ref = refOf(def);
  files.set(pathFor(def), stringify(def));
  const pin = { ...ref, title: def.title, commit: 'b'.repeat(40) };
  const runtime = {
    revision: 'b'.repeat(64),
    controller: 'a'.repeat(64),
    runner: 'c'.repeat(64),
    crds: 'd'.repeat(64),
    bundle: '4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c',
    readersVerified: true,
    engines: ['argo'],
    checker: true,
    offerings: [ref.digest],
    overrideOfferings: [ref.digest],
  };
  const cfg = catalogs[0];
  const access = (enabled: boolean) => {
    const settings = readSettings(
      new ConfigReader({
        iacstack: {
          catalogs: [
            {
              ...cfg,
              registry: { entries: [pin], bindings: [def.kind === 'Offering' && def.source] },
              destinations: cfg.destinations.map((d) =>
                enabled ? { ...d, nativeRuntime: runtime } : d,
              ),
            },
          ],
        },
      }),
    );
    return session(
      settings,
      'user:default/payment',
      new Set(['consume']),
      new Set(['group:default/payment']),
    );
  };
  const inputs = {
    enabled: false,
    label: '007',
    replicas: 0,
    tags: { team: 'payments' },
    ports: [443, 8443],
  };
  const payload = {
    ...order,
    ref,
    values: Object.fromEntries(Object.entries(inputs).map(([k, v]) => ['instance.' + k, v])),
  };
  await assert.rejects(preview(access(false), payload, repo));
  const reviewed = await preview(access(true), payload, repo);
  const stack = parse(reviewed.files[0].content);
  assert.deepEqual(stack.spec.inputs, inputs);
  assert.deepEqual(stack.spec.allowedOverrides, def.allowedOverrides);
  assert.equal(stack.spec.sourceRef.version, source.revision);
  assert.equal(stack.spec.reconciliation.driftCheckMode, 'ReadOnly');
  assert.equal(stack.spec.wireProfile, undefined);
  await libraryPreview(access(true), payload, repo, false, { stamp: reviewed.stamp, task: 'one' });
  assert.deepEqual(writes, ['payment-infra']);
  const moved: Repository = async (scope) => ({
    ...(await repo(scope)),
    resolveRelease: async () => 'f'.repeat(40),
  });
  await assert.rejects(
    libraryPreview(access(true), payload, moved, false, { stamp: reviewed.stamp, task: 'moved' }),
  );
  assert.deepEqual(writes, ['payment-infra']);
  runtime.overrideOfferings = [];
  await assert.rejects(preview(access(true), payload, repo));
  runtime.overrideOfferings = [ref.digest];
  runtime.checker = false;
  await assert.rejects(preview(access(true), payload, repo));
});

test('Studio reopens native pins, edits every profile and keeps earlier versions immutable', async () => {
  const { repo, files } = lab();
  const native = { ...source, engine: 'argo', release: 'v1' };
  const def = {
    ...offering,
    version: 'v2',
    apiVersion: 'portal.iacstack.io/v1alpha3',
    wireProfile: 'native-json-v1',
    source: native,
    contexts: {},
    schema: empty,
    reconciliation: { mode: 'OnDemand' },
    lifecycle: { deletionPolicy: 'Retain' },
  } as Definition;
  const ref = refOf(def);
  files.set(pathFor(def), stringify(def));
  const cfg = catalogs[0];
  const settings = readSettings(
    new ConfigReader({
      iacstack: {
        catalogs: [
          {
            ...cfg,
            registry: {
              bindings: [source, native],
              entries: [
                ...cfg.registry.entries,
                { ...ref, title: def.title, commit: 'b'.repeat(40) },
              ],
            },
          },
        ],
      },
    }),
  );
  const author = session(settings, 'user:default/designer', new Set(['design']), new Set());
  const view = libraryView(author.libraries![0]);
  const opened = await details(view, ref, await repo(view.scope));
  assert.deepEqual(opened.definition, def);
  const legacy = await details(view, refOf(offering), await repo(view.scope));
  assert.equal(legacy.definition?.apiVersion, 'portal.iacstack.io/v1alpha2');
  for (const reconciliation of [
    { mode: 'OnDemand' },
    { mode: 'Continuous' },
    ...['ReadOnly', 'Reconcile'].map((driftCheckMode) => ({
      mode: 'Continuous',
      driftCheckMode,
      driftCheckInterval: '2h',
    })),
  ]) {
    const definition = { ...opened.definition, version: 'v3', reconciliation };
    const inp = { ...draft, definition, base: ref };
    const simulated = await libraryPreview(
      author,
      { ...inp, service: 'demo', values: {} },
      repo,
      true,
    );
    assert.deepEqual(parse(simulated.files[0].content).spec.reconciliation, reconciliation);
    const edit = await preview(author, inp, repo);
    assert.deepEqual(parse(edit.files[0].content).reconciliation, reconciliation);
  }
  await assert.rejects(preview(author, { ...draft, definition: def, base: ref }, repo));
});

test('Payments Linux Web Server v1 verifies three independent releases on both engines', async () => {
  for (const engine of ['argo', 'tekton'] as const) {
    const { files, repo, writes } = lab();
    const common = { version: 'v1', apiVersion: 'portal.iacstack.io/v1alpha3' as const };
    const defs = [
      ['compute', 'terraform-infra', 'aws/ec2'],
      ['agents', 'ansible-automation', 'playbooks/install-agents'],
      ['nginx', 'platform-scripts', 'operations/configure-nginx'],
      ['inspect', 'platform-scripts', 'operations/http-check'],
    ].map(
      ([id, repoName, location], i) =>
        ({
          ...common,
          kind: 'Offering' as const,
          wireProfile: 'native-json-v1' as const,
          id,
          title: id,
          source: {
            repository: 'https://github.com/example/' + repoName,
            release: 'v1',
            revision: 'abc'[Math.min(2, i)].repeat(40),
            engine,
            path: location,
            workflow: engine + '-' + id,
          },
          schema: {
            ...empty,
            properties: { server: { type: 'string' as const, pattern: '^[a-z-]+$' } },
            required: ['server'],
          },
          contexts: {},
          lifecycle: { deletionPolicy: 'Retain' },
          reconciliation:
            i === 3
              ? { mode: 'OnDemand' }
              : i === 2
                ? { mode: 'Continuous', driftCheckInterval: '2h', driftCheckMode: 'ReadOnly' }
                : { mode: 'Continuous' },
        }) as Definition,
    );
    const children = defs.slice(0, 3);
    const composite = {
      ...common,
      kind: 'GoldenPath',
      id: 'linux-web-server',
      title: 'Linux Web Server',
      shared: empty,
      stacks: children.map((d, i) => ({
        name: d.id,
        offering: refOf(d),
        dependsOn: i ? [defs[i - 1].id] : [],
        parameters: { server: { fixed: 'payments-web' } },
      })),
    } as Definition;
    const all = [...defs, composite];
    for (const d of all) files.set(pathFor(d), stringify(d));
    const sources = defs.map((d) => {
      if (d.kind !== 'Offering') throw Error();
      return d.source;
    });
    const registered: Repository = async (scope) => ({
      ...(await repo(scope)),
      resolveRelease: async (repository, release) => {
        const selected = sources.find((s) => s.repository === repository && s.release === release);
        assert.ok(selected);
        return selected.revision;
      },
    });
    const cfg = catalogs[0];
    const settings = readSettings(
      new ConfigReader({
        iacstack: {
          catalogs: [
            {
              ...cfg,
              registry: {
                bindings: sources,
                entries: all.map((d) => ({
                  ...refOf(d),
                  title: d.title,
                  commit: 'b'.repeat(40),
                  ...(d === composite ? { requires: children.map(refOf) } : {}),
                })),
              },
              destinations: cfg.destinations.map((d) =>
                d.id === 'payment'
                  ? {
                      ...d,
                      nativeRuntime: {
                        revision: 'b'.repeat(64),
                        controller: 'a'.repeat(64),
                        runner: 'c'.repeat(64),
                        crds: 'd'.repeat(64),
                        bundle: '4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c',
                        readersVerified: true,
                        engines: [engine],
                        checker: true,
                        offerings: defs.map((d) => refOf(d).digest),
                      },
                    }
                  : d,
              ),
            },
          ],
        },
      }),
    );
    const access = (team: string) =>
      session(
        settings,
        'user:default/' + team,
        new Set(['consume']),
        new Set(['group:default/' + team]),
      );
    const input = { ...order, ref: refOf(composite), values: {} };
    await assert.rejects(preview(access('orders'), input, registered));
    const result = await preview(access('payment'), input, registered);
    const stacks = result.files.map((f) => parse(f.content));
    assert.equal(stacks.length, 3);
    for (const [index, s] of stacks.entries()) {
      assert.equal(s.spec.sourceRef.version, sources[index].revision);
      assert.equal(s.spec.reconciliation.mode, 'Continuous');
      assert.equal(s.spec.inputs.server, 'payments-web');
      assert.deepEqual(
        (s.spec.dependsOn ?? []).map((r: { name: string }) => r.name),
        index ? [stacks[index - 1].metadata.name] : [],
      );
    }
    const proc = await preview(
      access('payment'),
      { ...order, ref: refOf(defs[3]), values: { 'instance.server': 'payments-web' } },
      registered,
    );
    assert.equal(parse(proc.files[0].content).spec.reconciliation.mode, 'OnDemand');
    assert.deepEqual(writes, []);
  }
});

import { capture, observeTask } from '../plugins/backend/src/proposals';
test('D01-D04 trusted completion follows the exact proposal, never implies sync or another actor grant', async () => {
  const { payment, orders, repo } = lab();
  const url = 'https://github.com/example/review/pull/1';
  let merged = false;
  const source: Repository = async (s) => ({
    ...(await repo(s)),
    observe: async (number, branch, files, expectedHead) => {
      const head = 'e'.repeat(40);
      if (expectedHead) assert.equal(expectedHead, head);
      return {
        proof: { number, branch, files, head, createdAt: '2026-12-29T00:00:00Z' },
        observation: merged
          ? { state: 'merged', commit: 'f'.repeat(40), url }
          : { state: 'open', url },
      };
    },
  });
  const tracker = capture(source, payment, order, 'abc');
  const { stamp } = await preview(payment, order, source);
  await libraryPreview(payment, order, tracker.bound, false, { task: 'abc', stamp });
  const task = {
    id: 'abc',
    status: 'processing',
    spec: {
      templateInfo: { entityRef: 'template:default/iacstack-golden' },
      user: { ref: payment.user },
      steps: [{ id: 'propose', action: 'iacstack:golden' }],
      parameters: { payload: JSON.stringify(order) },
      output: { iacstackReceipt: '${{ steps.propose.output.receipt }}' },
    },
  };
  const read = async (path: string) =>
    path
      ? [
          {
            type: 'completion',
            taskId: 'abc',
            body: { output: { iacstackReceipt: tracker.receipt() } },
          },
        ]
      : task;
  const check = () => observeTask(payment, 'abc', read, source);
  assert.equal((await check()).state, 'submitted');
  task.status = 'completed';
  assert.equal((await check()).state, 'open');
  merged = true;
  const result = await check();
  assert.equal(result.state, 'merged');
  assert(!('sync' in result));
  await assert.rejects(observeTask(orders, 'abc', read, source));
  task.spec.parameters.payload = JSON.stringify({ ...order, service: 'altered' });
  await assert.rejects(check());
  task.spec.output.iacstackReceipt = '';
  assert.equal((await check()).state, 'unknown');
});

import { snapshot as reviewedSnapshot } from '../plugins/backend/src/snapshot';
import { audience } from '../plugins/backend/src/audience';

const reviewedPolicy = {
  version: 'audience/v1',
  catalog: 'platform',
  entries: [
    { pin: refOf(offering), authors: ['author'] },
    {
      pin: refOf(path),
      authors: ['author'],
      pathAudience: [{ grant: 'payment', destination: 'payment' }],
      composition: [{ node: 'queue', child: refOf(offering), destination: 'payment' }],
    },
  ],
};
function independent() {
  const fixture = lab();
  const c = fixture.payment.libraries![0].config;
  c.grants.forEach((g, i) => (g.id = ['author', 'payment', 'orders'][i]));
  c.audience = audience.parse(reviewedPolicy);
  return fixture;
}
test('I01–I04 exact reviewed path works without conferring child discovery or submission', async () => {
  const { repo, payment, orders, author, writes } = independent();
  const view = async (p: Session) => libraryView(await reviewedSnapshot(p.libraries![0], repo));
  const a = await view(payment);
  assert.deepEqual(
    search(a, {}).items.map((x) => x.id),
    ['inbox'],
  );
  assert.equal(search(a, { uses: refOf(offering).digest }).total, 0);
  assert(!JSON.stringify(search(a, {})).includes('offeringCount'));
  assert.equal(search(await view(orders), {}).total, 0);
  assert.equal(search(await view(author), {}).total, 2);
  const scm = await repo(a.scope);
  await assert.rejects(details(a, refOf(offering), scm));
  const safe = await details(a, refOf(path), scm);
  assert(!JSON.stringify(safe).includes('mail'));
  await assert.rejects(preview(payment, { ...order, ref: refOf(offering) }, repo));
  const p = await preview(payment, order, repo);
  await libraryPreview(payment, order, repo, false, { task: 'first', stamp: p.stamp });
  assert.equal(writes.length, 1);
  payment.libraries![0].config.audience!.entries[1].composition = [];
  await assert.rejects(
    libraryPreview(payment, order, repo, false, { task: 'second', stamp: p.stamp }),
  );
  assert.equal(writes.length, 1);
  assert.equal(search(await view(payment), {}).total, 0);
});
test('A01–A04 reviewed snapshots refresh without mutating static settings and reject mixed revisions', async () => {
  const { repo, payment, files, heads } = independent();
  const a = payment.libraries![0];
  delete a.config.audience;
  a.config.reviewed = { reviewers: ['reviewer'], owners: ['owner'] };
  a.config.registry.entries = [];
  let empty = true,
    change = false;
  const source: Repository = async (s) => ({
    ...(await repo(s)),
    async snapshot() {
      const commit = heads.source;
      if (change) heads.source = 'a'.repeat(40);
      return {
        policy: JSON.stringify(reviewedPolicy),
        files: empty ? [] : [...files].map(([path, text]) => ({ path, text, commit })),
      };
    },
  });
  const load = () => reviewedSnapshot(a, source);
  assert.equal(search(libraryView(await load()), {}).total, 0);
  empty = false;
  assert.equal(search(libraryView(await load()), {}).total, 1);
  assert.equal((await load()).config.registry.entries.length, 2);
  assert.equal(a.config.registry.entries.length, 0);
  const p = await preview(payment, order, source);
  assert.equal(p.files.length, 1);
  change = true;
  await assert.rejects(load());
  change = false;
  files.set(pathFor(offering), 'invalid');
  await assert.rejects(load());
});
test('I policy is bound to a single catalog and cannot silently take over legacy grants', () => {
  const policy = audience.parse(JSON.parse(readFileSync('examples/audience-v1.json', 'utf8')));
  const original = lab().payment.libraries![0].config;
  assert(!libraries.safeParse([{ ...original, audience: policy }]).success);
  const { payment } = independent(),
    config = payment.libraries![0].config;
  assert(!libraries.safeParse([{ ...config, id: 'other' }]).success);
  assert(
    !libraries.safeParse([
      { ...config, grants: config.grants.map((g) => ({ ...g, catalogVersions: [] })) },
    ]).success,
  );
});
