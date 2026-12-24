import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';
import { access, settings, Call } from '../plugins/backend/src/access';
import {
  goldenInput,
  parseBlueprint,
  inspectBlueprint,
  proposal,
} from '../plugins/backend/src/blueprint';
import { destination, published, offer } from '../plugins/backend/src/golden';
import { stackSchema } from '../plugins/backend/src/contract';
const config = parse(readFileSync('examples/golden-config.yaml', 'utf8'));
const sha = 'a'.repeat(40);
config.catalog.revision = 'fb0aeeae07c927a66f3c948d83dcf71e348a285d';
config.catalog.golden.published[0].commit = sha;
const scope = settings.parse([
  {
    ...config,
    api: 'https://example.org',
    cluster: 'golden',
    namespace: 'day2-operations',
    team: 'alpha',
    environment: 'sandbox',
    entities: [],
    deployment: { namespace: 'platform', name: 'portal', version: 'v0.5.0' },
  },
])[0];
const ref = { name: 'commerce', version: 'v1' };
const yaml = readFileSync('blueprints/commerce/v1.yaml', 'utf8');
const b = parseBlueprint(yaml);
const values = { 'ec2.size': 'medium', 'ec2.replicas': 2, 'rds.backup': true };
const base = { namespace: scope.namespace, cluster: scope.cluster };
const order = { ...base, ...ref, mode: 'consume', service: 'orders', values };
const user = (id: string) =>
  access([scope], 'user:default/' + id, new Set(['fleet', 'consume', 'design']));
test('versioned Golden Path produces the exact Kind YAML bundle and only published form fields', () => {
  const t = parse(readFileSync('examples/golden.yaml', 'utf8'));
  assert.equal(t.metadata.name, 'iacstack-golden');
  assert.deepEqual(
    t.spec.steps.map((s: { action: string }) => s.action),
    ['iacstack:golden'],
  );
  const result = proposal(scope, goldenInput.parse(order), b);
  assert.deepEqual(
    inspectBlueprint(scope, b).fields.map((f) => f.key),
    Object.keys(values),
  );
  assert.equal(result.files.length, 4);
  for (const f of result.files) {
    assert.equal(f.content, readFileSync('examples/golden/' + f.path, 'utf8'));
    const raw = parse(f.content);
    assert.equal(raw.metadata.namespace, scope.namespace);
    assert.equal(stackSchema.shape.spec.parse(raw.spec).sourceRef.version, scope.catalog!.revision);
    assert.equal(
      Object.values(raw.spec.inputs).every((v) => typeof v === 'string'),
      true,
    );
    assert.doesNotMatch(f.content, /kind: (Workflow|Secret)|stringData|runtimeOverrides/);
  }
  assert.equal(
    proposal(scope, goldenInput.parse({ ...base, mode: 'design', definition: b })).files[0].content,
    yaml,
  );
});
test('reject cycles, self, missing and duplicate edges and duplicate stack identities', () => {
  for (const deps of [['ansible'], ['network'], ['unknown'], ['ec2', 'ec2']]) {
    const invalid = structuredClone(b);
    invalid.stacks[0].dependsOn = deps;
    assert.throws(() => inspectBlueprint(scope, invalid));
  }
  assert.throws(() => inspectBlueprint(scope, { ...b, stacks: [...b.stacks, b.stacks[0]] }));
});
test('no arbitrary paths, providers, workflow references, missing fields, scripts or raw secrets', () => {
  for (const patch of [
    { name: '../unsafe' },
    { version: 'main' },
    { namespace: 'prod' },
    { sourceRef: {} },
    { workflowRef: {} },
    { kind: 'Workflow' },
  ]) {
    assert.throws(() => parseBlueprint(stringify({ ...b, ...patch })));
  }
  for (const extra of [
    '\nname: other',
    '\nscript: !custom a',
    '\nexternal: &bad { command: [run] }\ncopy: *bad',
  ])
    assert.throws(() => parseBlueprint(yaml + extra));
  for (const value of ['inline', 'other#db', '../../etc#key']) {
    const bad = structuredClone(b);
    bad.stacks[2].parameters.credentials_ref = { fixed: value };
    assert.throws(() => inspectBlueprint(scope, bad));
  }
  for (const patch of [
    { service: '../../other' },
    { values: {} },
    { values: { ...values, 'network.size': 'small' } },
    { values: { ...values, 'ec2.replicas': '2' } },
    { values: { ...values, 'rds.backup': 1 } },
    { values: { ...values, 'ec2.size': 'xlarge' } },
    { namespace: 'different' },
    { branch: 'other' },
  ])
    assert.throws(() => proposal(scope, goldenInput.parse({ ...order, ...patch }), b));
  const bad = structuredClone(scope);
  bad.catalog!.golden!.types[0].fields[0].key = 'script';
  assert.throws(() => settings.parse([bad]));
});
test('author and consumer separation, explicit published commit and identity binding', async () => {
  const a = user('designer'),
    r = user('squad');
  assert.equal(offer(r[0])?.types, undefined);
  assert.equal(offer(a[0])?.published, undefined);
  assert.throws(() => destination(a, goldenInput.parse(order)));
  assert.throws(() =>
    destination(r, goldenInput.parse({ ...base, mode: 'design', definition: b })),
  );
  assert.throws(() => destination(r, goldenInput.parse({ ...order, cluster: 'west' })));
  const mixed = structuredClone(scope);
  mixed.grants[0].actions.push('consume');
  assert.throws(() => settings.parse([mixed]));
  let reads = 0;
  const read: Call = async (path) => {
    reads++;
    assert.equal(
      path,
      '/repos/example/platform-gitops/contents/blueprints/commerce/v1.yaml?ref=' + sha,
    );
    return {
      path: 'blueprints/commerce/v1.yaml',
      encoding: 'base64',
      type: 'file',
      content: Buffer.from(yaml).toString('base64'),
    };
  };
  await assert.rejects(published(a[0], ref, read));
  await assert.rejects(published(r[0], { ...ref, version: 'v2' }, read));
  assert.equal(reads, 0);
  assert.deepEqual(await published(r[0], ref, read), b);
  const different = structuredClone(scope);
  different.catalog!.golden!.published[0].commit = 'b'.repeat(40);
  assert.notEqual(
    proposal(scope, goldenInput.parse(order), b).stamp,
    proposal(different, goldenInput.parse(order), b).stamp,
  );
});
