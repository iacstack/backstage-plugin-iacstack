import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RetryPanel } from '../plugins/frontend/src/Operations';
import { apiVersion, Failure, stackSchema } from '../plugins/backend/src/contract';
import {
  Client,
  retryResource,
  controllerVersion,
  retryKind,
  resources,
  runtime,
  compatible,
} from '../plugins/backend/src/access';
import { retrySpec, retryIdentity, retryDigest, readRetry } from '../plugins/backend/src/retry';
import {
  execute,
  readStack,
  snapshot,
  input,
  eligible,
  runSpec,
  prepareRetry,
} from '../plugins/backend/src/commands';
import { retryView } from '../plugins/backend/src/router';

const intent = {
  namespace: 'ops',
  stack: 'worker',
  uid: 'stack-uid',
  generation: 3,
  revisionAnnotation: '',
  operation: 'apply',
  inputs: { instance_id: 'a', note: 'a<&>\u2028\u2029' },
};
const run = {
  intent,
  intentHash: '739abcedcf761f601f09b7b7b1035c8e0deb9ff03949f9157b94577009da5b24',
  workflowRef: 'alias',
  workflow: 'worker-0123-4',
  workflowUID: 'old-uid',
  trigger: 'GitOps',
  attempt: 0,
  sequence: 4,
  retryEligible: true,
  closure: 'Confirmed',
  finishedAt: '2026-02-02T00:00:00Z',
  reason: 'ExecutionFailed',
  result: 'Failed',
  integration: {
    namespace: 'flows',
    intent: 'intent',
    templateRef: 'template',
    state: '',
    extra: { '10': 'ten', '2': 'two' },
  },
  resolvedSource: { reference: 'rev', binding: 'bound' },
};
const raw = {
  apiVersion,
  kind: 'IaCStack',
  metadata: {
    namespace: 'ops',
    name: 'worker',
    uid: 'stack-uid',
    generation: 3,
    resourceVersion: '4',
  },
  spec: {
    workflowRef: { name: 'alias' },
    sourceRef: { repository: 'offline', path: 'local' },
    inputs: { instance_id: 'b' },
    allowedOverrides: { instance_id: { enum: ['a', 'b'] } },
  },
  status: {
    capabilities: {
      version: 'v1',
      generation: 3,
      alias: 'alias',
      engine: 'argo',
      intentHash: run.intentHash,
      integrationHash: run.intentHash,
      claimProtocol: 'ControllerClaimV1',
      managedApproval: false,
      retry: true,
      reviewDigest: false,
      check: false,
    },
    execution: run,
  },
};
const s = stackSchema.parse(raw);
const values = { instance_id: ['a'] };
const spec = retrySpec(s, run, values);
const previous = retryIdentity(spec);
const command = { action: 'retry', snapshot: snapshot(s), confirmed: true, previous };
const image =
  'ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802';
const name = 'retry-' + run.workflow;
const saved = {
  apiVersion,
  kind: retryKind,
  metadata: { ...raw.metadata, name, uid: 'request', generation: 1 },
  spec,
};
function fixture(
  opts: {
    denied?: string;
    discovery?: boolean;
    image?: string;
    ready?: number;
    lost?: number;
    conflict?: boolean;
    stale?: boolean;
    noExecution?: boolean;
  } = {},
) {
  const creates: unknown[] = [];
  let reads = 0;
  const c = {
    base: '/ns/',
    scope: {
      namespace: 'ops',
      deployment: {
        namespace: 'platform',
        name: 'controller',
        version: controllerVersion,
        image: image,
      },
    },
    grant: {
      targets: [{ name: 'worker', workflow: 'alias', authorizedRunner: controllerVersion, values }],
    },
    allowed: (v: string) => opts.denied !== v,
    call: async (path: string, method = 'GET', body?: unknown) => {
      if (path === '/ns/iacstacks/worker') {
        reads++;
        if (opts.noExecution) return { ...raw, status: {} };
        if (reads > 1 && opts.stale)
          return { ...raw, metadata: { ...raw.metadata, resourceVersion: '5' } };
        return raw;
      }
      if (path.endsWith('/deployments/controller'))
        return {
          metadata: { generation: 2 },
          status: {
            observedGeneration: 2,
            replicas: 2,
            updatedReplicas: 2,
            readyReplicas: opts.ready ?? 2,
          },
          spec: {
            replicas: 2,
            template: {
              spec: { containers: [{ name: 'controller', image: opts.image ?? image }] },
            },
          },
        };
      if (path === '/apis/iacstack.io/v1alpha1')
        return {
          groupVersion: apiVersion,
          resources: [
            ...Object.values(resources).map((name) => ({ name })),
            {
              name: retryResource,
              kind: retryKind,
              namespaced: opts.discovery ?? true,
              verbs: ['get', 'create'],
            },
          ],
        };
      if (path.endsWith('selfsubjectaccessreviews')) {
        const attr = (
          body as {
            spec: { resourceAttributes: { resource: string; verb: string; name?: string } };
          }
        ).spec.resourceAttributes;
        assert.equal(attr.resource, retryResource);
        assert.equal(attr.name, attr.verb === 'get' ? name : undefined);
        return { status: { allowed: attr.verb !== opts.denied } };
      }
      if (path === '/ns/' + retryResource + '?fieldValidation=Strict' && method === 'POST') {
        creates.push(body);
        if (opts.lost) throw new Failure(opts.lost, 'Unavailable');
        return saved;
      }
      assert.equal(method, 'GET');
      assert.equal(path, '/ns/' + retryResource + '/' + name);
      if (!opts.lost) throw new Failure(404, 'NotFound');
      return opts.conflict ? { ...saved, spec: { ...spec, sequence: 8 } } : saved;
    },
  } as unknown as Client;
  return { c, creates };
}
test('RetrySpec golden wire preserves unprojected keys, nulls, HTML and numeric key ordering', () => {
  assert.equal(
    spec.snapshotHash,
    '35d00668129c4b04b9306b6aeab4a0716b7eb13a5988908ad3adfdda2265a27b',
  );
  assert.equal(spec.runRequestUID, '');
  assert.equal(spec.origin, 'GitOps');
  assert.equal(spec.stackRef.revisionAnnotation, '');
  assert.throws(() => retryDigest({ n: Number.MAX_SAFE_INTEGER + 1 }));
  const binding = {
    name: 'req',
    uid: 'prior',
    baseIntentHash: 'a'.repeat(64),
    overridesHash: 'b'.repeat(64),
  };
  const effective = { ...intent, runRequest: binding };
  const retry = {
    ...run,
    trigger: 'Retry',
    origin: 'OnDemand',
    runRequest: binding,
    intent: effective,
    intentHash: retryDigest(effective),
    baseIntent: intent,
  };
  const actual = retrySpec(
    stackSchema.parse({ ...raw, status: { ...raw.status, execution: retry } }),
    retry,
    values,
  );
  assert.equal(actual.origin, 'OnDemand');
  assert.equal(actual.runRequestUID, 'prior');
  assert.notEqual(actual.snapshotHash, spec.snapshotHash);
});
test('empty stack execution remains readable; unverified, rollout, discovery and digest mismatches never authorize retry', async () => {
  const idle = await readStack(fixture({ noExecution: true }).c, 'worker');
  assert.equal(idle.execution, undefined);
  const { c } = fixture({ image: 'ghcr.io/iacstack/iacstack-controller:unverified' });
  c.scope.deployment.version = 'unverified';
  assert.equal(await compatible(c), false);
  assert.equal((await retryView(c, s, run, await runtime(c))).reason, 'IncompatibleRuntime');
  await assert.rejects(execute(c, 'worker', command), /Unsupported/);
  for (const o of [{ discovery: false }, { ready: 1 }, { image: image + 'b' }]) {
    const f = fixture(o);
    assert.equal(await runtime(f.c), undefined);
    await assert.rejects(execute(f.c, 'worker', command), /Unsupported/);
    assert.equal(f.creates.length, 0);
  }
  assert.equal(await compatible(fixture().c), true);
});
test('projection preserves false, missing and diagnostics without inferring business eligibility', async () => {
  for (const reason of [
    'OutcomeUncertain',
    'ClaimRecorded',
    'Suspended',
    'ApprovalClosed',
    'ExecutionMissing',
    'StaleAttempt',
    'DependencyBlocked',
    'EvidenceUnavailable',
    undefined,
  ]) {
    const eligible = reason && reason !== 'EvidenceUnavailable' ? false : undefined;
    const r = { ...run, retryEligible: eligible, retryBlockedReason: reason };
    const st = stackSchema.parse({ ...raw, status: { ...raw.status, execution: r } });
    const view = await retryView(fixture().c, st, r, controllerVersion);
    assert.equal(view.state, eligible === false ? 'Blocked' : 'Unknown');
    assert.equal(view.reason, reason ?? 'EvidenceUnavailable');
    assert.ok(!view.previous);
    assert.throws(() => retrySpec(st, r, values));
  }
});
test('each user, frozen target and exact confirmation are checked again before CREATE', async () => {
  for (const denied of ['get', 'create', 'execution', 'requests', 'retry']) {
    const { c, creates } = fixture({ denied });
    assert.equal((await retryView(c, s, run, controllerVersion)).reason, 'Forbidden');
    await assert.rejects(execute(c, 'worker', command), /Forbidden/);
    assert.equal(creates.length, 0);
  }
  assert.throws(() => retrySpec(s, run, { instance_id: ['b'] }), /Forbidden/);
  for (const patch of [
    { generation: 4 },
    { uid: 'other' },
    { annotations: { 'iacstack.io/revision': 'changed' } },
  ]) {
    assert.throws(() => retrySpec({ ...s, metadata: { ...s.metadata, ...patch } }, run, values));
  }
  for (const patch of [{ confirmed: false }, { overrides: {} }, { spec }, { actor: 'admin' }])
    assert.throws(() => input.parse({ ...command, ...patch }));
  for (const patch of [
    { attempt: 1 },
    { sequence: 7 },
    { workflowUID: 'replaced' },
    { binding: 'c'.repeat(64) },
  ]) {
    await assert.rejects(
      execute(fixture().c, 'worker', { ...command, previous: { ...previous, ...patch } }),
      /Stale/,
    );
  }
  const f = fixture({ stale: true });
  await assert.rejects(execute(f.c, 'worker', command), /Stale/);
  assert.equal(f.creates.length, 0);
});
test('one strict deterministic CREATE, identical recovery after conflict or lost response', async () => {
  for (const lost of [undefined, 409, 503]) {
    const { c, creates } = fixture({ lost });
    const result = await execute(c, 'worker', command);
    assert.deepEqual(result, {
      uid: 'request',
      name,
      state: 'Submitted',
      binding: previous.binding,
    });
    assert.deepEqual(creates, [
      { apiVersion, kind: retryKind, metadata: { namespace: 'ops', name }, spec },
    ]);
  }
  const f = fixture({ lost: 409, conflict: true });
  await assert.rejects(execute(f.c, 'worker', command), /Conflict/);
  await assert.rejects(
    readRetry(f.c, s, { name, binding: previous.binding, uid: 'request' }),
    /Stale/,
  );
  await assert.rejects(readRetry(fixture({ lost: 503 }).c, s, { name, uid: 'other' }), /Stale/);
});
test('indeterminate delivery never creates twice, unknown or stale readback cannot show success', async () => {
  const { c, creates } = fixture({ lost: 503 });
  const call = c.call;
  c.call = async (path, ...rest) => {
    if (path.endsWith('/' + name)) throw new Failure(404, 'NotFound');
    return call(path, ...rest);
  };
  await assert.rejects(execute(c, 'worker', command), /OutcomeUnknown/);
  assert.equal(creates.length, 1);
  for (const status of [
    { observedGeneration: 2, phase: 'Succeeded' },
    { observedGeneration: 1, phase: 'Future' },
  ]) {
    c.call = async (path, ...rest) =>
      path.endsWith('/' + name) ? { ...saved, status } : call(path, ...rest);
    assert.equal(
      (await readRetry(c, s, { name, uid: 'request', binding: previous.binding })).phase,
      'Unknown',
    );
  }
});
test('Requests panel shows the precise failed attempt or the controller reason; no retry inputs', async () => {
  const retry = await retryView(fixture().c, s, run, controllerVersion);
  const show = (r: typeof retry) =>
    renderToStaticMarkup(createElement(RetryPanel, { retry: r, busy: false, submit: () => {} }));
  assert.match(show(retry), /Request retry/);
  assert.match(show(retry), /old-uid/);
  assert.doesNotMatch(show(retry), /instance_id|resolvedSource|<input/);
  for (const v of [undefined] as const)
    assert.doesNotMatch(show(await retryView(fixture().c, s, run, v)), /button/);
});
test('the pinned retry profile refuses missing, active or uncertain closure even if a stale eligible flag remains', async () => {
  for (const changes of [
    { closure: undefined },
    { closure: 'Active' },
    { closure: 'Unknown' },
    { closure: 'Future' },
    { finishedAt: undefined },
    { observationEndedAt: run.finishedAt },
  ]) {
    const x = { ...run, ...changes };
    const candidate = stackSchema.parse({ ...raw, status: { ...raw.status, execution: x } });
    assert.throws(() => retrySpec(candidate, x, values));
    const { c, creates } = fixture();
    assert.notEqual((await retryView(c, candidate, x, controllerVersion)).state, 'Eligible');
    assert.equal(creates.length, 0);
  }
});

test('native runtime requires operation grant and preserves a typed override, check recovers its own receipt', async () => {
  const { c } = fixture();
  const obj = {
    ...raw,
    spec: {
      ...raw.spec,
      inputs: { enabled: false },
      allowedOverrides: { enabled: { enum: [false, true] } },
    },
    status: {
      ...raw.status,
      observedGeneration: 3,
      capabilities: { ...raw.status.capabilities, check: true, resolutionHash: run.intentHash },
    },
  };
  const stack = stackSchema.parse(obj);
  c.scope.deployment.version = 'v0.8.0';
  c.scope.deployment.native = {
    readersVerified: true,
    bundle: '4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c',
    revision: 'a'.repeat(40),
    controllerSHA256: image.split(':')[1],
    crdsSHA256: 'b'.repeat(64),
    runnerSHA256: 'c'.repeat(64),
    integrationHashes: [run.intentHash],
  };
  const target = c.grant.targets[0];
  target.authorizedRunner = 'v0.8.0';
  target.native = {
    uid: 'stack-uid',
    generation: 3,
    engine: 'argo',
    operations: ['run', 'check'],
    integrationHash: run.intentHash,
    values: { enabled: [false, true] },
  };
  assert.equal(await runtime(c), 'v0.8.0');
  assert.equal(eligible(c, stack, 'v0.8.0', 'run'), true);
  assert.equal(eligible(c, stack, 'v0.8.0', 'reconcile'), false);
  assert.deepEqual(runSpec(c, stack, { enabled: false }, 'v0.8.0').runtimeOverrides, {
    enabled: false,
  });
  assert.throws(() => runSpec(c, stack, { enabled: 'false' }, 'v0.8.0'));
  const call = c.call;
  let record: Record<string, unknown> | undefined,
    posts = 0;
  c.call = (async (path: string, method: string, body: Record<string, unknown>) => {
    if (path.endsWith('/worker')) return obj;
    if (path.endsWith('/selfsubjectaccessreviews')) return { status: { allowed: true } };
    if (path === '/apis/iacstack.io/v1alpha1') {
      const info = (await call(path)) as { resources: unknown[] };
      info.resources.push({
        name: 'iacstackcheckrequests',
        namespaced: true,
        kind: 'IaCStackCheckRequest',
        verbs: ['get', 'create'],
      });
      return info;
    }
    if (path.includes('/iacstackcheckrequests')) {
      if (method === 'POST') {
        posts++;
        record = { ...body, metadata: { ...(body.metadata as object), uid: 'check-1' } };
        throw new Failure(503, 'Unavailable');
      }
      return record;
    }
    return call(path);
  }) as Client['call'];
  c.allowed = () => true;
  const command = {
    action: 'check',
    snapshot: snapshot(stack),
    key: 'c20610f3-1d5c-491e-8484-11692aa2c771',
  };
  const receipt = await execute(c, 'worker', command);
  assert.equal(receipt.uid, 'check-1');
  assert.equal((record!.spec as { operation: string }).operation, 'Check');
  await assert.rejects(execute(c, 'worker', { ...command, overrides: {} }));
  const effective = { ...intent, inputs: { enabled: true } };
  const failed = {
    ...run,
    intent: effective,
    intentHash: retryDigest(effective),
    integration: {
      ...run.integration,
      controllerClaim: true,
    },
  };
  const prior = stackSchema.parse({ ...obj, status: { ...obj.status, execution: failed } });
  await assert.rejects(prepareRetry(c, prior, failed, 'v0.8.0'));
  target.native.operations = ['retry'];
  const retry = await prepareRetry(c, prior, failed, 'v0.8.0');
  assert.equal(retry.spec.intentHash, failed.intentHash);
  assert.equal((await retryView(c, prior, failed, 'v0.8.0')).state, 'Eligible');
  assert.ok(!('runtimeOverrides' in retry.spec));
  target.native.values = { enabled: [false] };
  await assert.rejects(prepareRetry(c, prior, failed, 'v0.8.0'));
  target.native.operations = ['run'];
  await assert.rejects(execute(c, 'worker', command));
  assert.equal(posts, 1);
});
