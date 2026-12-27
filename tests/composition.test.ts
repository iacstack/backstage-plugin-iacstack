import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { ConfigReader } from '@backstage/config';
import { libraryPreview, details, libraryView } from '../plugins/backend/src/catalog';
import { session, readSettings } from '../plugins/backend/src/libraries';
import {
  sha256,
  checkedYaml,
  definition,
  keyOf,
  validateGraph,
  offering,
  pathFor,
  type Offering,
} from '../plugins/backend/src/offering';
import type { Repository } from '../plugins/backend/src/scm';
import { detail } from '../plugins/backend/src/router';
import { publications } from '../plugins/backend/src/publications';
import { stackSchema } from '../plugins/backend/src/contract';
import { canonical } from '../plugins/backend/src/native';
import { eligible } from '../plugins/backend/src/commands';
import { runtime } from '../plugins/backend/src/access';
import { verifyInline } from '../plugins/backend/src/argoInline';
import { inlineFixture, reader } from './argo-inline-fixture';

const read = (p: string) => readFileSync('examples/golden-path-085/' + p, 'utf8');
function example() {
  const config = parse(read('app-config.yaml'));
  const catalog = config.iacstack.catalogs[0];
  const dest = catalog.destinations[0];
  const bp = parse(read('blueprints/web-server/v1.yaml'));
  const offerings = bp.stacks.map((n: { offering: Offering }) => parse(read(pathFor(n.offering))));
  const actor = (id: string) =>
    session(
      readSettings(new ConfigReader(config)),
      'user:default/' + id,
      new Set(['design', 'consume']),
      new Set(),
    );
  const writes: unknown[] = [];
  const repo: Repository = async (scope) => ({
    read: async (file) => read(file),
    resolveRelease: async (repository, release) =>
      catalog.registry.bindings.find(
        (b: Offering['source']) => b.repository === repository && b.release === release,
      )?.revision,
    revision: async () => (scope.purpose === 'design' ? 'd'.repeat(40) : 'f'.repeat(40)),
    publish: async (proposal) => {
      assert.equal(scope.catalog?.repository, 'infra-requests');
      writes.push(proposal.files);
      return 'https://github.com/example/infra-requests/pull/1';
    },
  });
  const { kind, id, version, digest } = catalog.registry.entries[3];
  const order = {
    mode: 'consume',
    catalog: catalog.id,
    service: 'web',
    ref: { kind, id, version, digest },
    values: {},
  };
  const preview = async () => {
    const p = await libraryPreview(actor('squad'), order, repo);
    assert('stamp' in p);
    return p;
  };
  const graph = () => {
    const def = definition.parse(bp);
    assert(def.kind === 'GoldenPath');
    const modules: Map<string, Offering> = new Map();
    for (const o of offerings) modules.set(keyOf(o), offering.parse(o));
    validateGraph(def, modules);
  };
  return { bp, offerings, graph, order, actor, repo, preview, writes, dest };
}
test('0.8.5 central Golden Path renders the reviewed web stack with only symbolic references', async () => {
  const { order, bp, actor, repo, preview, writes } = example();
  const squad = actor('squad');
  const view = libraryView(squad.libraries![0]);
  const info = await details(view, order.ref, { read: async (p) => read(p) });
  assert.equal(info.definition, undefined);
  assert.deepEqual(
    info.form.fields.map((n) => Object.keys(n.schema.properties)),
    [['cidr'], ['instance_type'], []],
  );
  const sim = await libraryPreview(
    actor('designer'),
    { catalog: 'platform', mode: 'design', service: 'web', values: {}, definition: bp },
    repo,
    true,
  );
  assert('files' in sim);
  const reviewed = await preview();
  assert.equal(reviewed.files.length, 3);
  const [vpc, ec2, nginx] = reviewed.files.map((f, i) => {
    const manifest = parse(f.content);
    assert.equal(manifest.metadata.namespace, 'web');
    assert.deepEqual(manifest.spec, parse(sim.files[i].content).spec);
    assert.equal(manifest.spec.lifecycle.deletionPolicy, 'Retain');
    assert.equal(manifest.spec.sourceRef.version, ['a', 'b', 'c'][i].repeat(40));
    return manifest.spec;
  });
  assert.deepEqual(vpc.outputs, ['vpc_id', 'subnet_id', 'security_group_ids']);
  assert.equal(vpc.inputRefs, undefined);
  assert.equal(vpc.dependsOn, undefined);
  assert.deepEqual(ec2.dependsOn, [{ name: 'web-vpc' }]);
  assert.deepEqual(ec2.inputs, { instance_type: 't3.micro' });
  assert.deepEqual(
    ec2.inputRefs,
    Object.fromEntries(vpc.outputs.map((output: string) => [output, { stack: 'web-vpc', output }])),
  );
  assert.deepEqual(nginx.inputs, { listen_port: 80 });
  assert.deepEqual(nginx.dependsOn, [{ name: 'web-ec2' }]);
  assert.deepEqual(nginx.inputRefs, {
    host: { stack: 'web-ec2', output: 'private_ip' },
    host_vars: { stack: 'web-ec2', output: 'host_vars' },
  });
  assert.deepEqual(nginx.executionData, ['BUILD_ID']);
  assert.equal(nginx.outputs, undefined);
  assert.deepEqual(writes, []);
  await libraryPreview(squad, order, repo, false, { stamp: reviewed.stamp, task: 'one' });
  assert.deepEqual(writes, [reviewed.files]);
  await assert.rejects(
    libraryPreview(squad, { ...order, values: { 'nginx.host': 'untrusted' } }, repo),
  );
  await assert.rejects(
    libraryPreview(squad, { ...order, values: { 'ec2.security_group_ids': [] } }, repo),
  );
  assert.equal(writes.length, 1);
});
test('0.8.5 checks destination, claim protocol, approved pins and revalidates submission', async () => {
  const { preview, actor, dest, writes, order, repo } = example();
  const p = await preview(),
    rt = dest.nativeRuntime;
  rt.version = 'v0.8.0';
  await assert.rejects(preview());
  delete rt.version;
  await assert.rejects(preview());
  rt.version = 'v0.8.5';
  delete rt.claimProtocol;
  await assert.rejects(preview());
  rt.claimProtocol = 'ControllerClaimV1';
  rt.runner = 'a'.repeat(64);
  await assert.rejects(
    libraryPreview(actor('squad'), order, repo, false, { stamp: p.stamp, task: 'changed' }),
  );
  rt.offerings.shift();
  await assert.rejects(preview());
  assert.deepEqual(writes, []);
});
test('references follow final names, preserve native types and never fall back to defaults', async () => {
  const { bp, repo, actor } = example();
  bp.namePattern = '{node}-{instance}';
  const p = await libraryPreview(
    actor('designer'),
    {
      mode: 'design',
      catalog: 'platform',
      service: 'site',
      definition: bp,
      values: { 'ec2.instance_type': 't3.small' },
    },
    repo,
    true,
  );
  assert('files' in p);
  const { spec } = parse(p.files[1].content);
  assert.deepEqual(spec.dependsOn, [{ name: 'vpc-site' }]);
  assert.equal(spec.inputRefs.subnet_id.stack, 'vpc-site');
  assert.deepEqual(spec.inputs, { instance_type: 't3.small' });
});
test('strict graphs reject missing, cyclic, later, incompatible or constrained output sources', () => {
  example().graph();
  const withDefault = example();
  withDefault.offerings[1].schema.properties.vpc_id.default = 'placeholder';
  withDefault.graph();
  const invalid: Array<(e: ReturnType<typeof example>) => void> = [
    ({ bp }) => (bp.stacks[1].dependsOn = []),
    ({ bp }) => (bp.stacks[0].dependsOn = ['nginx']),
    ({ bp }) => bp.stacks.reverse(),
    ({ bp }) => (bp.stacks[1].parameters.vpc_id.output.stack = 'ec2'),
    ({ bp }) => (bp.stacks[1].parameters.vpc_id.output.name = 'missing'),
    ({ bp }) => (bp.stacks[2].parameters.host.output.stack = 'vpc'),
    ({ bp }) => (bp.stacks[1].parameters.vpc_id.output.name = 'security_group_ids'),
    ({ bp }) => (bp.stacks[1].parameters.vpc_id.output.namespace = 'other'),
    ({ bp }) => (bp.stacks[2].parameters.host.fixed = 'fake'),
    ({ bp }) => (bp.stacks[2].parameters.host_vars = { expose: true }),
    ({ bp }) => (bp.stacks[2].parameters.host_vars = { fixed: {} }),
    ({ bp }) => (bp.apiVersion = 'portal.iacstack.io/v1alpha2'),
    ({ offerings: o }) => (o[0].reconciliation.mode = 'OnDemand'),
    ({ offerings: o }) => (o[0].outputs.secret_key = { type: 'string' }),
    ({ offerings: o }) => (o[1].contexts = { vpc_id: 'network' }),
    ({ offerings: o }) => (o[1].allowedOverrides = { vpc_id: { enum: ['placeholder'] } }),
    ({ offerings: o }) => (o[1].schema.properties.vpc_id.enum = ['placeholder']),
    ({ offerings: o }) => (o[1].schema.properties.vpc_id.pattern = '^id$'),
    ({ offerings: o }) => (o[2].executionData = ['ACCESS_TOKEN']),
    ({ offerings: o }) =>
      (o[0].outputs = Object.fromEntries(
        Array.from({ length: 33 }, (_, i) => ['id_' + i, { type: 'string' }]),
      )),
    ({ offerings: o }) => (o[0].outputs.vpc_id.type = 'float'),
    ({ offerings: o }) => (o[0].outputs.vpc_id.sensitive = true),
  ];
  for (const change of invalid) {
    const e = example();
    change(e);
    assert.throws(e.graph, String(change));
  }
  assert.throws(() => checkedYaml(read('offerings/vpc/v1.yaml') + 'outputs: {}\n'));
});
function published() {
  const { s, w } = inlineFixture();
  const values = {
    private_ip: '10.42.0.7',
    ports: [80, 443],
    host_vars: { enabled: false, priority: 0 },
  };
  const attempt = { ...s.status.execution!, closure: 'Confirmed' };
  const origin = {
    version: 'v1',
    uid: s.metadata.uid,
    revision: '',
    generation: 1,
    sequence: attempt.sequence,
    workflowUID: attempt.workflowUID,
    intentHash: attempt.intentHash,
    observedAt: '2026-12-27T12:00:00Z',
  };
  const spec = {
    ...s.spec,
    outputs: Object.keys(values),
    executionData: ['BUILD_ID', 'EMPTY', 'REGION'],
  };
  const status = {
    ...s.status,
    execution: attempt,
    outputs: values,
    outputPublication: { ...origin, state: 'Fresh', sha256: sha256(canonical(values)) },
    executionData: { BUILD_ID: '17', EMPTY: '' },
    executionDataPublication: { ...origin, state: 'Collected' },
  };
  const stack = stackSchema.parse({ ...s, spec, status });
  return { stack, w, spec, status, values };
}
test('authorized status separates public outputs from metadata and never projects stale or unverified values', async () => {
  const { stack, w, spec, status, values } = published();
  const c = reader(stack, [w]);
  const t = c.grant.targets[0];
  assert.equal(await runtime(c), 'v0.8.0');
  assert.equal(eligible(c, stack, 'v0.8.0', 'review'), false);
  c.scope.deployment.version = 'v0.8.5';
  assert.equal(await runtime(c), 'v0.8.5');
  assert.equal(eligible(c, stack, 'v0.8.5', 'review'), false);
  t.authorizedRunner = 'v0.8.5';
  assert.equal(eligible(c, stack, 'v0.8.5', 'review'), true);
  assert.equal((await detail(c, stack, {}, spec)).publications, undefined);
  t.native!.operations.push('publications');
  const result = (await detail(c, stack, {}, spec)).publications;
  assert.deepEqual(result?.outputs?.values, values);
  assert.deepEqual(result?.executionData?.values, { BUILD_ID: '17', EMPTY: '' });
  assert.equal(result?.outputs?.state, 'Fresh');
  assert.equal(result?.executionData?.state, 'Collected');
  const deny = {
    ...c,
    allowed: (v: Parameters<typeof c.allowed>[0]) => v !== 'execution' && c.allowed(v),
  };
  assert.equal((await detail(deny, stack, {}, spec)).publications, undefined);
  for (const change of [
    { uid: 'another' },
    { revision: 'changed' },
    { state: 'Stale' },
    { state: 'Unavailable' },
    { sha256: 'f'.repeat(64) },
  ]) {
    stack.status.outputPublication = { ...status.outputPublication, ...change };
    const p = publications(stack, spec)!;
    assert.equal(p.outputs?.values, undefined);
    assert.doesNotMatch(JSON.stringify(p), /10\.42\.0\.7/);
  }
  stack.status.outputPublication = status.outputPublication;
  const nested = { ...values, host_vars: { password: 'must-stay-private' } };
  stack.status.outputs = nested;
  stack.status.outputPublication = {
    ...status.outputPublication,
    sha256: sha256(canonical(nested)),
  };
  assert.equal(publications(stack, spec)?.outputs?.state, 'Unverified');
  stack.status.outputPublication = status.outputPublication;
  stack.status.outputs = { ...values, hidden: 'extra' };
  assert.equal(publications(stack, spec)?.outputs?.state, 'Unverified');
  stack.status.executionDataPublication = {
    ...status.executionDataPublication,
    workflowUID: 'older',
  };
  assert.equal(publications(stack, spec)?.executionData?.values, undefined);
  c.scope.deployment.version = 'v0.8.6';
  assert.equal(await runtime(c), undefined);
});
test('strict inline Argo evidence accepts native composition and requires matching frozen provenance', () => {
  const { s, w } = inlineFixture();
  const param = w.spec.arguments.parameters[0];
  const { intent } = JSON.parse(param.value);
  const ref = { stack: 'db', output: 'id' };
  const origin = {
    ...ref,
    workflowUID: 'source',
    uid: 'source-stack',
    generation: 1,
    revision: '',
    sequence: 3,
    intentHash: 'd'.repeat(64),
    sha256: 'a'.repeat(64),
  };
  Object.assign(intent, {
    inputs: { ...intent.inputs, db_id: 'example' },
    outputs: ['url'],
    executionData: ['BUILD_ID'],
    inputRefs: { db_id: ref },
    inputRefProvenance: { db_id: origin },
  });
  const verify = () => {
    const digest = sha256(canonical(intent));
    param.value = JSON.stringify({ intent });
    return verifyInline(
      s,
      w,
      w.metadata.annotations['iacstack.io/native-binding'],
      true,
      'ops',
      'agent-' + digest.slice(0, 16) + '-2',
      digest,
    );
  };
  assert.equal(verify(), 'manual');
  origin.output = 'other';
  assert.throws(verify);
});
