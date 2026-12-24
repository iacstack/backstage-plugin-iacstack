import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiVersion,
  hash,
  stackSchema,
  summary,
  slotView,
  Failure,
  requestView,
} from '../plugins/backend/src/contract';
import {
  decisionSpec,
  runSpec,
  immutable,
  input,
  currentGate,
} from '../plugins/backend/src/commands';
import { Client, compatible, settings, access } from '../plugins/backend/src/access';
const metadata = {
  uid: 's',
  name: 'agent',
  namespace: 'ops',
  generation: 2,
  resourceVersion: '123',
};
const spec = {
  sourceRef: { repository: 'lab', path: 'agent' },
  workflowRef: { name: 'day2' },
  inputs: { instance_id: 'local-a', password: 'PRIVATE' },
  allowedOverrides: { instance_id: { pattern: 'local-[ab]', enum: ['local-a', 'local-b'] } },
};
const stack = (status: unknown = {}) =>
  stackSchema.parse({
    apiVersion,
    kind: 'IaCStack',
    metadata,
    spec,
    status: {
      capabilities: {
        version: 'v1',
        generation: 2,
        alias: 'day2',
        engine: 'argo',
        intentHash: h,
        integrationHash: h,
        claimProtocol: 'ControllerClaimV1',
        managedApproval: true,
        retry: true,
        reviewDigest: false,
        check: false,
      },
      ...(status as object),
    },
  });
const w = 'workflow-a',
  h = 'a'.repeat(64),
  planID = 'b'.repeat(64);
const execution = {
  workflow: 'job',
  workflowUID: w,
  phase: 'Waiting',
  approvalState: 'Pending',
  intentHash: h,
  integration: { namespace: 'ops' },
  intent: { namespace: 'ops', uid: 's', stack: 'agent', generation: 2, operation: 'apply' },
  approval: {
    workflowUID: w,
    workflow: 'job',
    intentHash: h,
    artifact: 'plan-review-text',
    artifactNodeID: 'job-1',
    nodeID: 'job-2',
    planID,
    pending: true,
    recordName: 'approval-' + hash(['s', w, 'job-2', planID]),
    required: ['chg'],
    expiresAt: '2099-01-01T00:00:00Z',
  },
};
const c = {
  scope: { namespace: 'ops', deployment: { version: 'v0.4.0' } },
  grant: {
    targets: [
      {
        name: 'agent',
        workflow: 'day2',
        authorizedRunner: 'v0.6.0',
        values: { instance_id: ['local-a'] },
      },
    ],
  },
} as unknown as Client;
test('CLI list prefers current generation and never infers clean drift', () => {
  const conditions = [
    { type: 'Ready', status: 'True', observedGeneration: 1 },
    { type: 'ExecutionWaiting', status: 'True', observedGeneration: 2 },
  ];
  assert.equal(summary(stack({ conditions, execution })).state, 'approval');
  assert.equal(
    summary(stack({ conditions, execution: { ...execution, finishedAt: '2026-01-01T00:00:00Z' } }))
      .state,
    'waiting',
  );
  assert.equal(summary(stack({ conditions: conditions.slice(0, 1) })).drift, 'Stale');
  assert.equal(summary(stack()).drift, 'Unknown');
  assert.equal(
    summary(stack({ conditions: [{ type: 'Idle', status: 'True' }], driftPending: true })).state,
    'idle',
  );
  assert.equal(summary(stack({ conditions, driftPending: true })).drift, 'Detected');
  assert.doesNotMatch(JSON.stringify(summary(stack({ execution }))), /PRIVATE|password|planID/);
});
test('only current policy decisions', () => {
  for (const v of ['AutoApply', 'Deny', 'RequireApproval', 'Other']) {
    for (const uid of [w, 'old']) {
      const s = stack({
        execution,
        result: { details: { policyWorkflowUID: uid, policyDecision: v } },
      });
      assert.equal(summary(s).policy, uid === w && v !== 'Other' ? v : 'Unknown');
      if (uid === w && v === 'Deny') assert.throws(() => currentGate(s));
    }
  }
});
test('human decision envelope, expiry and replacement', () => {
  const s = stack({ execution });
  assert.deepEqual(decisionSpec(s, planID, 'Approve', { chg: 'CHG42' }), {
    stack: 'agent',
    stackUID: 's',
    workflowUID: w,
    nodeID: 'job-2',
    planID,
    decision: 'Approve',
    fields: { chg: 'CHG42' },
  });
  assert.equal(decisionSpec(s, planID, 'Reject', {}).decision, 'Reject');
  assert.throws(() => decisionSpec(s, planID, 'Approve', {}));
  assert.throws(() => decisionSpec(s, planID, 'Reject', { actor: 'self' }));
  assert.throws(() => decisionSpec(s, h, 'Approve', { chg: 'a' }));
  for (const patch of [
    { workflowUID: 'other' },
    { nodeID: 'job-3' },
    { expiresAt: '2020-01-01T00:00:00Z' },
    { planID: h },
    { pending: false },
  ]) {
    assert.throws(() =>
      currentGate(
        stack({ execution: { ...execution, approval: { ...execution.approval, ...patch } } }),
      ),
    );
  }
  s.metadata.generation++;
  assert.throws(() => currentGate(s));
});
test('stack UID, generation, exact empty revision, constraints and inventory are independent', () => {
  assert.deepEqual(runSpec(c, stack(), {}).stackRef, {
    uid: 's',
    name: 'agent',
    generation: 2,
    revisionAnnotation: '',
  });
  for (const v of ['local-b', 'prefix-local-a', 'local-a\n', 'other'])
    assert.throws(() => runSpec(c, stack(), { instance_id: v }));
  assert.throws(() => runSpec(c, stack(), { command: 'exec' }));
  const bad = stack();
  bad.spec.allowedOverrides.instance_id.pattern = '[';
  assert.throws(() => runSpec(c, bad, {}));
  assert.throws(() => input.parse({ action: 'retry' }));
  assert.throws(() =>
    input.parse({
      action: 'reconcile',
      snapshot: h,
      slot: { sequence: 0, uid: 'slot', version: '1' },
      url: 'https://invalid',
    }),
  );
});
test('slot acceptance requires exact UID and sequence', () => {
  const slot = {
    apiVersion,
    kind: 'IaCStackReconcileRequest',
    metadata: { ...metadata, uid: 'slot' },
    spec: { stackUID: 's', sequence: 4 },
  };
  assert.equal(slotView(stack(), slot).state, 'Pending');
  assert.equal(
    slotView(stack({ lastReconcileRequest: { uid: 'slot', sequence: 4 } }), slot).state,
    'Accepted',
  );
  assert.equal(
    slotView(stack({ lastReconcileRequest: { uid: 'old', sequence: 4 } }), slot).state,
    'Pending',
  );
  assert.throws(() => slotView(stack(), { ...slot, spec: { stackUID: 'old', sequence: 4 } }));
});
test('requests never show prior stack or unknown future phase as success', () => {
  const r = {
    apiVersion,
    metadata,
    kind: 'IaCStackRunRequest',
    spec: { stackRef: { uid: 's', name: 'agent', generation: 2 } },
    status: { observedGeneration: 1, phase: 'Succeeded' },
  };
  assert.equal(requestView(stack(), r)?.phase, 'Unknown');
  r.spec.stackRef.uid = 'old';
  assert.equal(requestView(stack(), r), undefined);
});
test('ambiguous commit reads only the same name and checks immutable spec', async () => {
  for (const status of [409, 503]) {
    const client = {
      ...c,
      base: '/ops/',
      call: async (path: string, method?: string) => {
        if (method === 'POST') throw new Failure(status, 'Unknown');
        assert.equal(path, '/ops/runs/agent');
        return { apiVersion, kind: 'Run', metadata, spec: { a: 1 } };
      },
    };
    assert.equal((await immutable(client, 'runs', 'Run', 'agent', { a: 1 })).uid, 's');
    await assert.rejects(immutable(client, 'runs', 'Run', 'agent', { a: 2 }), /Conflict/);
  }
});
test('unknown principal and incompatible runtime fail closed', async () => {
  assert.equal(await compatible(c), false);
  assert.deepEqual(access([], 'user:default/test', new Set(['run'])), []);
  assert.throws(() => settings.parse([{ api: 'http://169.254.169.254' }]));
});
