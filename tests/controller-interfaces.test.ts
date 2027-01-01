// Historical proposed fixtures are separate from the r3 snapshot.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { isNative } from '../plugins/backend/src/access';
import { apiVersion, stackSchema } from '../plugins/backend/src/contract';
import { inlineFixture } from './argo-inline-fixture';
import { parseIntent, chooseWorkflow, checkDiscovery } from '../conformance/controller/interfaces';

const read = (name: string) => JSON.parse(readFileSync('conformance/controller/' + name, 'utf8'));
const alpha = read('0.8.5/3234ab1/contract.json'),
  next = read('0.8.7/876fa5e/proposed.json');
const spec = {
  sourceRef: {
    repository: 'https://github.com/example/module',
    path: 'modules/vpc',
    version: 'e'.repeat(40),
  },
  workflowRef: { name: 'web' },
  inputs: { enabled: false, port: 0, network: { zones: ['a'] } },
};
test('J01/J02/J08 discovery needs seven families per served version and never activates a proposed runtime', () => {
  assert.equal(isNative('v0.8.7'), true);
  assert.equal(isNative('v0.8.6'), false);
  assert.equal(next.runtimeDigest, null);
  assert.deepEqual(
    next.registered,
    alpha.resources.map((r: { kind: string }) => r.kind),
  );
  const rows = next.served.map((version: string) => ({
    groupVersion: 'iacstack.io/' + version,
    resources: alpha.resources,
  }));
  assert.ok(checkDiscovery(rows, alpha.resources, next.served));
  assert.ok(checkDiscovery(rows.slice(0, 1), alpha.resources, ['v1alpha1']));
  assert.ok(!checkDiscovery(rows.slice(0, 1), alpha.resources, next.served));
  assert.ok(
    !checkDiscovery(
      [{ ...rows[0], resources: alpha.resources.slice(1) }, rows[1]],
      alpha.resources,
      next.served,
    ),
  );
  const s = inlineFixture().s;
  assert(!stackSchema.safeParse({ ...s, apiVersion: 'iacstack.io/v1beta1' }).success);
  assert(
    !stackSchema.safeParse({ ...s, spec: { ...s.spec, pipelineRef: { name: 'web' } } }).success,
  );
});
test('J03/J05 retain typed data, canonical names, optional roots and both proposed conversion variants', () => {
  assert.deepEqual(parseIntent(spec, false, false), spec);
  const { workflowRef, ...rest } = spec;
  for (const aliases of next.aliasVariants)
    for (const version of next.served) {
      const alias = aliases.includes(version);
      const input = { ...rest, pipelineRef: workflowRef };
      if (alias) assert.deepEqual(parseIntent(input, true, alias), spec);
      else assert.throws(() => parseIntent(input, true, alias));
      assert.throws(() => parseIntent({ ...spec, pipelineRef: workflowRef }, true, alias));
      assert.throws(() => parseIntent({ ...spec, pipelineRef: { name: 'wrong' } }, true, alias));
      assert.throws(() => parseIntent({ ...rest, pipelineRef: { name: '!' } }, true, true));
    }
  for (const path of [undefined, '.']) {
    const root = { ...spec, sourceRef: { ...spec.sourceRef, path } };
    assert.throws(() => parseIntent(root, false, false));
    assert.equal(parseIntent(root, true, true).sourceRef.path, '.');
  }
  for (const path of ['', '/tmp', '../x', 'a/../b', 'a//b'])
    assert.throws(() =>
      parseIntent({ ...spec, sourceRef: { ...spec.sourceRef, path } }, true, true),
    );
});
test('J04 alias before exact before global; an invalid exact match must stop', () => {
  const list = [
    { namespace: '*', engine: 'argo', names: ['app', 'web'] },
    { namespace: 'dev', engine: 'tekton', names: ['web'] },
  ];
  assert.equal(chooseWorkflow('web', 'dev', list, {}, true), 'tekton');
  assert.equal(chooseWorkflow('web', 'dev', list, { web: 'legacy' }, true), 'legacy');
  assert.equal(chooseWorkflow('app', 'ops', list, {}, true), 'argo');
  assert.throws(() => chooseWorkflow('app', 'dev', list, {}, true));
  assert.throws(() => chooseWorkflow('app', 'ops', list, {}, false));
  assert.throws(() => chooseWorkflow(undefined, 'ops', list, {}, true));
  assert.equal(
    chooseWorkflow(undefined, 'ops', list, { default: 'legacy' }, false, 'default'),
    'legacy',
  );
  assert.throws(() => chooseWorkflow('web', 'dev', [...list, list[1]], {}, true));
});
test('J06/J07 mixed representation preserves object identity and never authorizes a changed attempt', () => {
  const s = inlineFixture().s;
  const beta = { ...s, apiVersion: 'iacstack.io/v1beta1' };
  assert.deepEqual(stackSchema.parse({ ...beta, apiVersion }), stackSchema.parse(s));
  assert.equal(beta.metadata.uid, s.metadata.uid);
  assert.equal(beta.metadata.generation, s.metadata.generation);
  const decision = (obj: typeof s) => [
    obj.metadata.uid,
    obj.metadata.generation,
    obj.status.execution?.workflowUID,
    obj.status.execution?.approval,
  ];
  assert.notDeepEqual(
    decision({ ...s, metadata: { ...s.metadata, generation: s.metadata.generation + 1 } }),
    decision(s),
  );
  assert.notDeepEqual(
    decision({ ...s, status: { ...s.status, execution: undefined } }),
    decision(s),
  );
});

import { reader } from './argo-inline-fixture';
import { runtime } from '../plugins/backend/src/access';
import { eligible } from '../plugins/backend/src/commands';
test('J08 production runtime and operation eligibility reject each missing or ambiguous 0.8.5 family', async () => {
  const { s, w } = inlineFixture(),
    c = reader(s, [w]),
    original = c.call;
  c.scope.deployment.version = 'v0.8.5';
  c.grant.targets[0].authorizedRunner = 'v0.8.5';
  const rows = alpha.resources.map((r: { kind: string; name: string; namespaced: boolean }) => ({
    ...r,
    verbs: ['get', 'create'],
  }));
  const stack = stackSchema.parse(s);
  for (const check of [false, true]) {
    const run = async (resources: unknown[]) => {
      c.call = async (path) =>
        path === '/apis/iacstack.io/v1alpha1'
          ? { groupVersion: 'iacstack.io/v1alpha1', resources }
          : original(path);
      return runtime(c, check);
    };
    assert.equal(await run(rows), 'v0.8.5');
    for (const [i, r] of rows.entries()) {
      const rest = rows.slice();
      rest.splice(i, 1);
      for (const bad of [
        rest,
        [...rows, r],
        [...rest, { ...r, namespaced: false }],
        [...rest, { ...r, kind: 'Other' }],
      ]) {
        const v = await run(bad);
        assert.equal(v, undefined, r.kind);
        assert.equal(eligible(c, stack, v, check ? 'check' : 'review'), false);
      }
    }
  }
});
import { readStack } from '../plugins/backend/src/commands';
const r3 = read('0.8.7/aac4e1b/contract.json');
test('INT-087 reads r3 alias and root without changing raw provenance', async () => {
  const { s, w } = inlineFixture(),
    c = reader(s, [w]);
  for (const version of ['v1alpha1', 'v1beta1']) {
    const wire = {
      ...s,
      apiVersion: 'iacstack.io/' + version,
      spec: {
        ...s.spec,
        workflowRef: undefined,
        pipelineRef: { name: 'agent' },
        sourceRef: { repository: 'my-repo' },
      },
    };
    c.call = async () => wire;
    c.scope.deployment.version = 'v0.8.5';
    await assert.rejects(readStack(c, 'agent'));
    c.scope.deployment.version = 'v0.8.7';
    const result = await readStack(c, 'agent');
    assert.deepEqual(result.rawSpec, wire.spec);
    assert.equal(result.stack.spec.workflowRef?.name, 'agent');
    assert.equal(result.stack.spec.sourceRef.path, '.');
    c.call = async () => ({
      ...wire,
      spec: { ...s.spec, sourceRef: { repository: 'repo', path: '.' } },
    });
    assert.equal((await readStack(c, 'agent')).stack.spec.sourceRef.path, '.');
    c.scope.deployment.version = 'v0.8.5';
    await assert.rejects(readStack(c, 'agent'));
    c.scope.deployment.version = 'v0.8.7';
    for (const bad of [
      { workflowRef: { name: 'agent' } },
      { sourceRef: { repository: 'repo', path: '../x' } },
      { pipelineRef: { name: 'BAD' } },
    ]) {
      c.call = async () => ({ ...wire, spec: { ...wire.spec, ...bad } });
      await assert.rejects(readStack(c, 'agent'));
    }
  }
});
test('INT-087 requires pinned revision and complete, unambiguous alpha and beta discovery', async () => {
  const { s, w } = inlineFixture(),
    c = reader(s, [w]),
    original = c.call,
    d = c.scope.deployment;
  d.version = 'v0.8.7';
  assert.equal(await runtime(c), undefined);
  d.native!.revision = r3.revision;
  assert.equal(await runtime(c), undefined);
  d.native!.crdsSHA256 = r3.crdsSHA256;
  assert.equal(await runtime(c), 'v0.8.7');
  for (const version of ['v1alpha1', 'v1beta1']) {
    const path = '/apis/iacstack.io/' + version;
    const groupVersion = 'iacstack.io/' + version;
    const rows = r3.resources.map((r: { name: string }) => ({ ...r, verbs: ['get', 'create'] }));
    for (const item of rows) {
      const rest = rows.filter((x: unknown) => x !== item);
      for (const resources of [
        rest,
        [...rows, item],
        [...rest, { ...item, kind: 'wrong' }],
        [...rest, { ...item, namespaced: false }],
      ]) {
        c.call = async (p) => (p === path ? { groupVersion, resources } : original(p));
        assert.equal(await runtime(c), undefined);
      }
    }
    c.call = async (p) => (p === path ? { groupVersion: 'wrong', resources: rows } : original(p));
    assert.equal(await runtime(c), undefined);
  }
});
test('an unsupported reader fails before discovery or any IaCStack request', async () => {
  const { s, w } = inlineFixture(),
    c = reader(s, [w]);
  c.scope.deployment.version = 'v0.9.0';
  let calls = 0;
  c.call = async () => {
    calls++;
    return s;
  };
  await assert.rejects(readStack(c, 'agent'), /Unsupported/);
  assert.equal(calls, 0);
});
