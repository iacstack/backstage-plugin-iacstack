import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';
import { settings, access } from '../plugins/backend/src/access';
import {
  catalogPreview,
  search,
  reopen,
  simulate,
  details,
  lifecycle,
  formOf,
} from '../plugins/backend/src/catalog';
import {
  checkedYaml,
  ref,
  keyOf,
  pathFor,
  registry,
  sha256,
  schema,
  definition,
  checkKeys,
} from '../plugins/backend/src/offering';
import { stackSchema } from '../plugins/backend/src/contract';
const read = (file: string) => readFileSync('examples/catalog/' + file, 'utf8');
const catalog = registry.parse(parse(read('registry.yaml')));
const target = { cluster: 'east', namespace: 'payment-prd' };
const scope = settings.parse([
  {
    ...target,
    team: 'payments',
    environment: 'lab',
    entities: [],
    api: 'https://example.org',
    deployment: { namespace: 'platform', name: 'manager', version: 'v0.6.0' },
    catalog: {
      owner: 'example',
      repository: 'gitops',
      module: 'https://github.com/example/modules',
      branch: 'main',
      registry: catalog,
    },
    grants: ['design', 'consume'].map((v) => ({
      user: 'user:default/' + v,
      identity: 'portal:' + v,
      tokenFile: 'unused',
      actions: ['fleet', v],
    })),
  },
])[0];
const user = (v: 'design' | 'consume') =>
  access([scope], 'user:default/' + v, new Set(['fleet', 'design', 'consume']))[0];
const designer = user('design'),
  squad = user('consume');
const pin = (i: number) => {
  const { kind, id, version, digest } = catalog.entries[i];
  return ref.parse({ kind, id, version, digest });
};
const linux = pin(3),
  base = read(pathFor(linux)),
  published = checkedYaml(base);
const scm = {
  read: async (path: string, commit: string) => {
    assert.ok(['b'.repeat(40), 'c'.repeat(40)].includes(commit));
    return read(path);
  },
  revision: async () => 'c'.repeat(40),
  publish: async () => {
    throw Error('No write allowed');
  },
};
const values = { 'shared.hostname': 'payment-edge' };
const consume = { ...target, service: 'payment', values, mode: 'consume', ref: linux };
const design = { ...target, mode: 'design', base: linux, definition: published };
const simulation = { ...design, service: 'payment', values };
test('a new offering and its composite stay undiscoverable until separate reviewed pins', async () => {
  const source = {
    ...catalog.bindings[0],
    path: 'modules/event-stream',
    engine: 'opentofu',
    workflow: 'plan-stream',
  };
  const data = registry.parse({ ...catalog, bindings: [...catalog.bindings, source] });
  const local = { ...scope, catalog: { ...scope.catalog!, registry: data } };
  const author = { ...designer, scope: local },
    requester = { ...squad, scope: local };
  const files = new Map<string, string>();
  const repo = {
    ...scm,
    read: async (path: string, sha: string) => files.get(path) ?? scm.read(path, sha),
  };
  const meta = {
    title: 'Event stream',
    description: 'Provision a partitioned stream',
    category: 'messaging',
    technology: 'opentofu',
    domain: 'payments',
    owner: 'platform',
    tags: [],
    id: 'event-stream',
    version: 'v1',
    kind: 'Offering',
  };
  const draft = {
    ...meta,
    apiVersion: 'portal.iacstack.io/v1alpha2',
    source,
    schema: {
      type: 'object',
      properties: { partitions: { type: 'integer', minimum: 1, maximum: 64, default: 3 } },
      required: ['partitions'],
      additionalProperties: false,
    },
  };
  const proposal = await catalogPreview(
    author,
    { ...target, mode: 'design', definition: draft },
    repo,
  );
  assert.equal(proposal.files[0].path, 'offerings/event-stream/v1.yaml');
  const offer = ref.parse({
    kind: meta.kind,
    id: meta.id,
    version: 'v1',
    digest: sha256(proposal.files[0].content),
  });
  const single = { ...consume, ref: offer, values: {} };
  files.set(proposal.files[0].path, proposal.files[0].content);
  assert.equal(search(requester, { q: 'event' }).total, 0);
  await assert.rejects(catalogPreview(requester, single, repo));
  const commit = await repo.revision();
  data.entries.push({ ...meta, ...offer, commit });
  assert.equal(search(author, { q: 'stream', category: 'messaging' }).total, 1);
  assert.equal(
    parse((await catalogPreview(requester, single, repo)).files[0].content).spec.inputs.partitions,
    '3',
  );
  const gp = {
    ...meta,
    id: 'event-pipeline',
    kind: 'GoldenPath',
    technology: 'composite',
    title: 'Event pipeline',
  };
  const definition = {
    ...gp,
    apiVersion: draft.apiVersion,
    shared: { type: 'object', properties: {}, required: [], additionalProperties: false },
    stacks: [
      {
        name: 'stream',
        offering: offer,
        dependsOn: [],
        parameters: { partitions: { expose: true } },
      },
      {
        name: 'web',
        offering: pin(2),
        dependsOn: ['stream'],
        parameters: { port: { fixed: 8080 }, server_name: { context: 'service' } },
      },
    ],
  };
  const input = { ...target, mode: 'design', definition };
  const sample = { service: 'payment-feed', values: { 'stream.partitions': 6 } };
  const preview = await simulate(author, { ...input, ...sample }, repo);
  const blueprint = await catalogPreview(author, input, repo);
  const pair = ref.parse({
    kind: gp.kind,
    id: gp.id,
    version: 'v1',
    digest: sha256(blueprint.files[0].content),
  });
  const order = { ...consume, ...sample, ref: pair };
  files.set(blueprint.files[0].path, blueprint.files[0].content);
  await assert.rejects(catalogPreview(requester, order, repo));
  const next = registry.parse({
    ...data,
    entries: [...data.entries, { ...gp, ...pair, commit, requires: [offer, pin(2)] }],
  });
  local.catalog.registry = next;
  assert.equal(search(requester, { q: 'event' }).total, 2);
  const actual = await catalogPreview(requester, order, repo);
  assert.deepEqual(actual.files, preview.files);
  const [stream, web] = actual.files.map((f) => parse(f.content).spec);
  assert.equal(stream.inputs.partitions, '6');
  assert.equal(web.inputs.server_name, 'payment-feed');
  assert.equal(web.inputs.port, '8080');
  assert.deepEqual(web.dependsOn, [{ name: 'payment-feed-stream' }]);
  await assert.rejects(
    catalogPreview(requester, { ...order, values: { ...sample.values, 'web.port': 9000 } }, repo),
  );
});
test('Linux Web Server reopens by exact pin, simulation and consumption use identical files and bounded forms', async () => {
  const a = await reopen(designer, linux, scm);
  assert.equal(stringify(a.def, { lineWidth: 0 }), base);
  assert.deepEqual(a.def, published);
  const form = await details(squad, linux, scm);
  assert.equal(form.definition, undefined);
  assert.equal(form.modules, undefined);
  assert.deepEqual(form.form, formOf(a));
  assert.deepEqual(
    form.form.fields.map((f) => Object.keys(f.schema.properties)),
    [['instance_type'], ['version'], ['port']],
  );
  const result = await simulate(designer, simulation, { read: scm.read });
  assert.deepEqual(Object.keys(result).sort(), ['files', 'simulation']);
  const actual = await catalogPreview(squad, consume, scm);
  assert.deepEqual(actual.files, result.files);
  const [vm, agents, web] = result.files.map((f) =>
    stackSchema.shape.spec.parse(parse(f.content).spec),
  );
  assert.equal(vm.inputs.backups, 'false');
  assert.equal(agents.inputs.version, '0');
  assert.equal(vm.inputs.disk_size, '32');
  assert.equal(vm.inputs.instance_type, 'small');
  assert.equal(agents.inputs.credentials_ref, 'linux-agent#config');
  assert.equal(web.inputs.server_name, vm.inputs.hostname);
  assert.deepEqual(web.dependsOn, [{ name: 'payment-agents' }]);
  assert.equal(web.inputs.port, '8080');
  assert.equal(vm.inputs.owner, undefined);
  assert.equal(vm.inputs.environment, undefined);
  assert.equal(vm.inputs.service, undefined);
  assert.ok(
    [vm, agents, web].every((v) => Object.values(v.inputs).every((t) => typeof t === 'string')),
  );
});
test('individual request handles omitted defaults, explicit false and zero, and separate Ansible schemas', async () => {
  const r = await catalogPreview(
    squad,
    { ...consume, ref: pin(0), values: { 'instance.hostname': 'api', 'instance.backups': false } },
    scm,
  );
  assert.equal(r.files.length, 1);
  assert.equal(parse(r.files[0].content).spec.inputs.backups, 'false');
  const a = await catalogPreview(
    squad,
    {
      ...consume,
      ref: pin(1),
      values: { 'instance.agent_type': 'inventory', 'instance.version': 0 },
    },
    scm,
  );
  assert.equal(parse(a.files[0].content).spec.inputs.version, '0');
  await assert.rejects(
    catalogPreview(
      squad,
      { ...consume, ref: pin(2), values: { 'instance.agent_type': 'audit' } },
      scm,
    ),
  );
});
test('pure simulation rejects impersonation, forged context, unauthorized fields and invalid values', async () => {
  await assert.rejects(simulate(squad, simulation, scm));
  for (const patch of [
    { user: squad.grant.user },
    { namespace: 'outside' },
    { service: '../bad' },
    { receipt: 'fake' },
    { mode: 'consume' },
    { repository: 'elsewhere' },
  ])
    await assert.rejects(simulate(designer, { ...simulation, ...patch }, scm));
  for (const v of [
    { 'nginx.port': 79 },
    { 'agents.version': '0' },
    { 'compute.disk_size': 16 },
    { 'shared.hostname': 'bad.name' },
    { 'agents.credentials_ref': 'new#secret' },
    { 'shared.service': 'admin' },
    { 'compute.owner': 'self' },
  ]) {
    await assert.rejects(simulate(designer, { ...simulation, values: { ...values, ...v } }, scm));
    await assert.rejects(catalogPreview(squad, { ...consume, values: { ...values, ...v } }, scm));
  }
  await assert.rejects(catalogPreview(designer, simulation, scm));
  await assert.rejects(catalogPreview(designer, consume, scm));
});
test('versioned proposals for both kinds preserve v1, reject stale source and include base in digest', async () => {
  for (const i of [0, 3]) {
    const r = pin(i),
      original = read(pathFor(r));
    const d = checkedYaml(original);
    const editing = { ...design, base: r, definition: { ...d, version: 'v2' } };
    const p = await catalogPreview(designer, editing, scm);
    assert.equal(p.previous?.content, original);
    assert.equal(p.files.length, 1);
    assert.equal(p.files[0].path, pathFor({ ...r, version: 'v2' }));
    assert.equal(sha256(p.files[0].content), p.digest);
    assert.equal(sha256(original), r.digest);
    const changed = await catalogPreview(designer, editing, {
      ...scm,
      revision: async () => 'b'.repeat(40),
    });
    assert.notEqual(p.stamp, changed.stamp);
    await assert.rejects(catalogPreview(designer, { ...editing, definition: d }, scm));
    await assert.rejects(catalogPreview(designer, { ...editing, base: undefined }, scm));
    await assert.rejects(
      catalogPreview(designer, editing, {
        ...scm,
        read: async (path, c) => (c[0] === 'c' ? 'moved' : read(path)),
      }),
    );
  }
});
test('reject invalid graph, unbound inputs, incompatible sharing, digest substitution and mutable sources', async () => {
  if (published.kind !== 'GoldenPath') throw Error();
  for (const action of [
    'cycle',
    'absent',
    'duplicate',
    'field',
    'double',
    'unused',
    'type',
    'digest',
    'secret',
  ]) {
    const d = structuredClone(published),
      [vm, agent, nginx] = d.stacks;
    if (action === 'cycle') vm.dependsOn = ['nginx'];
    if (action === 'absent') agent.dependsOn = ['invisible'];
    if (action === 'duplicate') agent.name = vm.name;
    if (action === 'field') delete vm.parameters.hostname;
    if (action === 'double') Object.assign(vm.parameters.disk_size, { expose: true });
    if (action === 'unused') d.shared.properties.unused = { type: 'integer' };
    if (action === 'type') nginx.parameters.port = { shared: 'hostname' };
    if (action === 'digest') agent.offering.digest = 'a'.repeat(64);
    if (action === 'secret') agent.parameters.credentials_ref = { fixed: 'outside#config' };
    await assert.rejects(simulate(designer, { ...simulation, definition: d }, scm));
  }
  const original = checkedYaml(read(pathFor(pin(0))));
  if (original.kind !== 'Offering') throw Error();
  for (const path of [
    'modules/../x',
    'modules/%2f',
    'modules/other',
    'modules/é',
    'modules/a.b',
    '//outside',
  ]) {
    await assert.rejects(
      simulate(
        designer,
        {
          ...simulation,
          values: { 'instance.hostname': 'test' },
          base: pin(0),
          definition: { ...original, source: { ...original.source, path } },
        },
        scm,
      ),
    );
  }
  assert.throws(() =>
    definition.parse({ ...original, source: { ...original.source, revision: 'latest' } }),
  );
});
test('closed schemas, safe patterns, YAML and secret references', () => {
  const valid = { type: 'object', properties: {}, required: [], additionalProperties: false };
  for (const p of [
    { type: 'number' },
    { type: 'string', pattern: '^(a+)+$' },
    { type: 'string', format: 'url' },
    { type: 'integer', default: false },
    { type: 'string', enum: ['hello', 'hello'] },
    { type: 'boolean', minimum: 0 },
    { type: 'string', default: 'ghp_canary' },
    { type: 'string', pattern: '^x$' + 'x'.repeat(128) },
  ])
    assert.throws(() => schema.parse({ ...valid, properties: { example: p } }));
  for (const k of [
    'password',
    'script',
    'constructor',
    'token',
    'credential_ref',
    'foo_ref',
    'api_key',
    'command',
    'repository',
  ])
    assert.throws(() => schema.parse({ ...valid, properties: { [k]: { type: 'string' } } }));
  assert.throws(() => checkKeys(JSON.parse('{"a":{"__proto__":{}}}')));
  for (const extra of [
    '\nid: other',
    '\n__proto__: hidden',
    '\nextra: !script abc',
    '\n---\nid: second',
  ])
    assert.throws(() => checkedYaml(base + extra));
});
test('search pages 320+ lightweight records after scope filtering and excludes unauthorized facets and version badges', async () => {
  const a = structuredClone(scope),
    records = a.catalog!.registry!.entries;
  for (let i = 0; i < 320; i++)
    records.push({ ...records[0], id: 'unit-' + i, title: 'Compute ' + i });
  const v2 = { ...records[3], version: 'v2', owner: 'hidden' };
  records.push(v2);
  const person = {
    ...squad,
    scope: a,
    grant: { ...squad.grant, catalogVersions: records.slice(0, -1).map(keyOf) },
  };
  const page = search(person, {
    q: 'compute',
    kind: 'Offering',
    page: '2',
    tag: 'linux',
    technology: 'opentofu',
  });
  assert.equal(page.items.length, 12);
  assert.equal(page.total, 321);
  assert.ok(!JSON.stringify(page).match(/hidden|source|schema|commit|requires/));
  assert.equal(lifecycle(person, linux).newer, false);
  assert.equal(lifecycle({ ...person, grant: squad.grant }, linux).newer, true);
  records[3].deprecated = true;
  assert.equal(lifecycle(person, linux).deprecated, true);
  delete records[3].deprecated;
  assert.equal(lifecycle(person, linux).deprecated, null);
  person.grant.catalogVersions.shift();
  assert.equal(search(person, { kind: 'GoldenPath' }).total, 0);
  await assert.rejects(details(person, linux, scm));
  assert.throws(() => lifecycle(person, linux));
  assert.throws(() => search(person, { page: '0' }));
  await assert.rejects(reopen(squad, { ...linux, digest: 'f'.repeat(64) }, scm));
});
test('request context maps once, owner and environment are bound on the server', async () => {
  if (published.kind !== 'GoldenPath') throw Error();
  const d = structuredClone(published);
  d.stacks[0].parameters.hostname = { context: 'owner' };
  d.stacks[2].parameters.server_name = { context: 'service' };
  d.shared.properties = {};
  d.shared.required = [];
  const sample = { ...simulation, definition: d, values: {} };
  const r = await simulate(designer, sample, scm);
  assert.equal(parse(r.files[0].content).spec.inputs.hostname, scope.team);
  assert.equal(parse(r.files[2].content).spec.inputs.server_name, simulation.service);
  await assert.rejects(
    simulate(designer, { ...sample, values: { 'compute.hostname': 'other' } }, scm),
  );
  d.stacks[0].parameters.hostname = { context: 'environment' };
  const same = await simulate(designer, sample, scm);
  assert.equal(parse(same.files[0].content).spec.inputs.hostname, scope.environment);
  d.stacks[1].parameters.credentials_ref = { context: 'service' };
  await assert.rejects(simulate(designer, sample, scm));
});
import { checkedJson } from '../plugins/backend/src/offering';
test('duplicate keys at either JSON boundary, source substitution and secret grant escalation fail closed', async () => {
  assert.deepEqual(checkedJson(JSON.stringify(simulation)), simulation);
  for (const data of ['{"a":1,"a":2}', '{"x":{"a":0,"\\u0061":false}}', '{"constructor":"bad"}'])
    assert.throws(() => checkedJson(data));
  const o = checkedYaml(read(pathFor(pin(1))));
  if (o.kind !== 'Offering') throw Error();
  for (const patch of [
    { id: 'different' },
    { version: 'v2' },
    { source: { ...o.source, repository: 'https://elsewhere.invalid/fake/source' } },
  ])
    await assert.rejects(
      simulate(
        designer,
        {
          ...simulation,
          base: undefined,
          definition: { ...o, ...patch },
          values: { 'instance.agent_type': 'audit' },
        },
        scm,
      ),
    );
});
test('a newly registered source SHA cannot move an existing Golden Path', async () => {
  const current = await catalogPreview(squad, consume, scm);
  const s = structuredClone(scope),
    reg = s.catalog!.registry!,
    old = reg.entries[0];
  const source = checkedYaml(read(pathFor(old)));
  if (source.kind !== 'Offering') throw Error();
  source.version = 'v2';
  source.source.revision = 'd'.repeat(40);
  const yaml = stringify(source, { lineWidth: 0 });
  reg.bindings.push(source.source);
  reg.entries.push({ ...old, version: 'v2', digest: sha256(yaml) });
  const user = { ...squad, scope: s };
  const next = await catalogPreview(user, consume, scm);
  assert.deepEqual(next.files, current.files);
  assert.equal(lifecycle(user, pin(0)).newer, true);
  const order = await catalogPreview(
    user,
    {
      ...consume,
      ref: { ...pin(0), version: 'v2', digest: sha256(yaml) },
      values: { 'instance.hostname': 'payment-edge' },
    },
    { ...scm, read: async () => yaml },
  );
  assert.equal(parse(order.files[0].content).spec.sourceRef.version, 'd'.repeat(40));
});
