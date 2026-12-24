import { apiVersion, stackSchema, hash } from '../plugins/backend/src/contract';
const intent = {
  namespace: 'ops',
  uid: 's',
  stack: 'agent',
  generation: 1,
  operation: 'apply',
  inputs: { instance_id: 'local-a' },
};
export const planID = 'a'.repeat(64),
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
export const stack = stackSchema.parse({
  apiVersion,
  kind: 'IaCStack',
  metadata,
  spec: { workflowRef: { name: 'manual' }, sourceRef: { repository: 'demo', path: 'test' } },
  status: {
    capabilities: {
      version: 'v1',
      generation: 1,
      alias: 'manual',
      engine: 'argo',
      intentHash,
      integrationHash: intentHash,
      claimProtocol: 'ControllerClaimV1',
      managedApproval: true,
      retry: true,
      reviewDigest: false,
      check: false,
    },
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
export const workflow = {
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
      plan: {
        id: 'plan',
        type: 'Pod',
        templateName: 'published',
        outputs: { artifacts: [{ name: 'review' }] },
      },
    },
  },
};

export const pod = {
  metadata: {
    name: 'plan-pod',
    uid: 'p',
    annotations: { 'workflows.argoproj.io/node-id': 'plan' },
    ownerReferences: [{ kind: 'Workflow', controller: true, uid: 'w', name: 'wf' }],
  },
};
