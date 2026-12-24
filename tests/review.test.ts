import { test } from 'node:test';
import assert from 'node:assert/strict';
import { review } from '../plugins/backend/src/evidence';
import { currentGate } from '../plugins/backend/src/commands';
import { apiVersion, stackSchema, hash } from '../plugins/backend/src/contract';
import { Client } from '../plugins/backend/src/access';

const intent = {
  namespace: 'ops',
  uid: 's',
  stack: 'agent',
  generation: 1,
  operation: 'apply',
  inputs: { instance_id: 'local-a' },
};
const planID = 'a'.repeat(64),
  intentHash = 'b'.repeat(64);
const gate = {
  intentHash,
  workflow: 'wf',
  artifact: 'review',
  planID,
  expiresAt: '2099-01-01T00:00:00Z',
};
const value = JSON.stringify(gate);
const metadata = {
  namespace: 'ops',
  name: 'agent',
  uid: 's',
  generation: 1,
  resourceVersion: '13',
};
const stack = stackSchema.parse({
  apiVersion,
  kind: 'IaCStack',
  metadata,
  spec: { workflowRef: { name: 'manual' }, sourceRef: { repository: 'demo', path: 'test' } },
  status: {
    execution: {
      intent,
      intentHash,
      workflow: 'wf',
      workflowUID: 'w',
      phase: 'Waiting',
      approvalState: 'Pending',
      integration: {
        namespace: 'ops',
        approvalRequest: 'decision',
        templateRef: 'trusted',
        serviceAccountName: 'runner',
      },
      approval: {
        ...gate,
        workflowUID: 'w',
        nodeID: 'wait',
        artifactNodeID: 'plan',
        pending: true,
        recordName: 'approval-' + hash(['s', 'w', 'wait', planID]),
      },
    },
  },
});
const workflow = {
  metadata: {
    ...metadata,
    uid: 'w',
    name: 'wf',
    labels: {
      'iacstack.io/stack-uid': 's',
      'iacstack.io/workflow': 'iacstack',
      'iacstack.io/stack-namespace': 'ops',
      'iacstack.io/stack-name': 'agent',
    },
  },
  spec: {
    workflowTemplateRef: { name: 'trusted' },
    serviceAccountName: 'runner',
    arguments: {
      parameters: [
        { name: 'intent', value: JSON.stringify({ intent, intentHash, workflow: 'wf' }) },
      ],
    },
  },
  status: {
    outputs: { parameters: [{ name: 'decision', value }] },
    nodes: {
      wait: {
        id: 'wait',
        type: 'Suspend',
        phase: 'Running',
        inputs: { parameters: [{ name: 'iacstack-approval-request', value }] },
      },
      plan: { id: 'plan', type: 'Pod', outputs: { artifacts: [{ name: 'review' }] } },
    },
  },
};
const client = {
  grant: {
    user: 'user:default/reviewer',
    targets: [{ name: 'agent', workflow: 'manual', values: { instance_id: ['local-a'] } }],
  },
  scope: { cluster: 'east', workflowNamespaces: ['ops'], artifacts: ['review'] },
  allowed: () => true,
  call: async () => workflow,
  argo: async (path: string) => {
    assert.equal(path, '/artifact-files/ops/workflows/wf/plan/outputs/review');
    return 'No secrets.';
  },
} as unknown as Client;

test('managed review binds published output, exact node, actor, bytes and Workflow UID', async () => {
  const gate = currentGate(stack);
  const a = await review(client, stack, gate);
  assert.equal(a.planID, planID);
  const b = await review({ ...client, argo: async () => 'changed' }, stack, gate);
  assert.notEqual(a.receipt, b.receipt);
  await assert.rejects(review({ ...client, allowed: () => false }, stack, gate), /Forbidden/);
  for (const bad of [
    '<script>alert(1)</script>',
    'authorization: abc',
    'token=foo',
    '-----BEGIN PRIVATE KEY-----',
  ]) {
    await assert.rejects(review({ ...client, argo: async () => bad }, stack, gate), /Unsupported/);
  }
  const replacement = { ...workflow, metadata: { ...workflow.metadata, uid: 'replaced' } };
  let first = true;
  await assert.rejects(
    review(
      {
        ...client,
        call: async () => {
          if (first) {
            first = false;
            return workflow;
          }
          return replacement;
        },
      },
      stack,
      gate,
    ),
    /Stale/,
  );
  await assert.rejects(review({ ...client, call: async () => replacement }, stack, gate), /Stale/);
});
