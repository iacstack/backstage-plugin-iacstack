import { readFileSync } from 'node:fs';
const compositionResources: { name: string; kind: string; namespaced: boolean }[] = JSON.parse(
  readFileSync('conformance/controller/0.8.5/3234ab1/contract.json', 'utf8'),
).resources;
import { createHash } from 'node:crypto';
import {
  access,
  settings,
  prefix,
  resources,
  retryKind,
  retryResource,
  type Client,
  type Verb,
} from '../plugins/backend/src/access';
import { hash, stackSchema } from '../plugins/backend/src/contract';
import { canonical, type InputValue } from '../plugins/backend/src/native';
import { stack, workflow, pod, planID } from './evidence-fixture';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const digest = (value: InputValue) => sha(canonical(value));
export const previewText = 'One planned change.\n';
const integrationHash = 'f'.repeat(64);
const image = 'example.invalid/controller@sha256:' + 'c'.repeat(64);
const verbs: Verb[] = ['detail', 'history', 'execution', 'logs', 'artifact', 'review', 'requests'];
const user = 'user:default/reviewer';
export function authorizedReader() {
  const scopes = settings.parse([
    {
      api: 'https://cluster.invalid',
      argo: 'https://argo.invalid',
      cluster: 'east',
      namespace: 'ops',
      team: 'payment',
      environment: 'lab',
      entities: [],
      workflowNamespaces: ['ops'],
      publishedLogs: ['published'],
      artifacts: ['review'],
      deployment: {
        version: 'v0.8.0',
        namespace: 'platform',
        name: 'controller',
        image,
        native: {
          bundle: '4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c',
          readersVerified: true,
          revision: 'b'.repeat(40),
          controllerSHA256: 'c'.repeat(64),
          runnerSHA256: 'a'.repeat(64),
          crdsSHA256: 'b'.repeat(64),
          integrationHashes: [integrationHash],
        },
      },
      grants: [
        {
          user,
          identity: 'portal:reviewer',
          tokenFile: 'unused',
          actions: verbs,
          targets: [
            {
              name: 'agent',
              workflow: 'manual',
              authorizedRunner: 'v0.8.0',
              values: { instance_id: ['local-a'] },
              native: {
                uid: 's',
                generation: 1,
                integrationHash,
                engine: 'argo',
                operations: ['review'],
                values: {},
              },
            },
          ],
        },
      ],
    },
  ]);
  return access(scopes, user, new Set(verbs))[0];
}

export function inlineFixture(sequence = 2, uid = 'w', revision = 'current') {
  const intent = {
    ...stack.status.execution!.intent!,
    revisionAnnotation: '',
    deleting: false,
    workflowRef: { name: 'manual' },
    sourceRef: { repository: 'demo', path: 'test', version: 'v1' },
    inputs: { instance_id: 'local-a', enabled: false, count: 0 },
    runRequest: {
      name: 'request',
      uid: 'request-uid',
      baseIntentHash: 'd'.repeat(64),
      overridesHash: 'e'.repeat(64),
    },
  };
  const intentHash = digest(intent);
  const name = 'agent-' + intentHash.slice(0, 16) + '-' + sequence;
  const spec = {
    serviceAccountName: 'runner',
    entrypoint: 'run',
    arguments: { parameters: [{ name: 'intent' }] },
    volumes: [{ name: 'work', emptyDir: {} }],
    templates: [
      {
        name: 'run',
        steps: [[{ name: 'plan', template: 'published' }], [{ name: 'wait', template: 'wait' }]],
      },
      {
        name: 'published',
        container: { image: 'example.invalid/tool:' + revision, args: ['<plan> & check'] },
      },
      { name: 'wait', suspend: {} },
    ] satisfies [InputValue, InputValue, InputValue],
  };
  const integration = {
    namespace: 'ops',
    templateRef: 'manual',
    serviceAccountName: 'runner',
    intent: 'intent',
    state: 'execution-progress',
    authorization: 'authorization-request',
    result: 'execution-result',
    resolvedSource: 'execution-binding',
    approvalRequest: 'decision',
    controllerClaim: true,
    reviewDigest: true,
    registration: {
      stackNamespace: 'ops',
      templateUID: 'template-' + revision,
      accountUID: 'account',
      digest: digest(spec),
    },
  };
  const preview = {
    workflowUID: uid,
    sha256: sha(previewText),
    size: Buffer.byteLength(previewText),
    mediaType: 'text/plain',
  };
  const request = {
    workflow: name,
    intentHash,
    planID,
    artifact: 'review',
    expiresAt: '2099-01-01T00:00:00Z',
    preview,
  };
  const announcement = JSON.stringify(request);
  const approval = {
    ...stack.status.execution!.approval!,
    ...request,
    workflowUID: uid,
    recordName: 'approval-' + hash(['s', uid, 'wait', planID]),
  };
  const reviewBinding = {
    version: 'v1',
    state: 'Current',
    reason: 'Bound',
    stackUID: 's',
    sequence,
    observedGeneration: 1,
    workflowUID: uid,
    planID,
    nodeID: 'wait',
    expiresAt: request.expiresAt,
  };
  const s = stackSchema.parse({
    ...stack,
    status: {
      observedGeneration: 1,
      capabilities: {
        ...stack.status.capabilities,
        reviewDigest: true,
        intentHash,
        integrationHash,
      },
      conditions: [
        { type: 'ExecutionWaiting', status: 'True', reason: 'Waiting', observedGeneration: 1 },
      ],
      execution: {
        ...stack.status.execution,
        sequence,
        workflow: name,
        workflowUID: uid,
        intentHash,
        intent,
        integration,
        approval,
        reviewBinding,
      },
    },
  });
  const w = {
    apiVersion: 'argoproj.io/v1alpha1',
    kind: 'Workflow',
    metadata: {
      ...workflow.metadata,
      uid,
      name,
      annotations: { 'iacstack.io/native-binding': JSON.stringify(integration) },
    },
    spec: {
      ...spec,
      arguments: {
        parameters: [
          { name: 'intent', value: JSON.stringify({ workflow: name, intentHash, intent }) },
        ],
      },
    },
    status: {
      outputs: { parameters: [{ name: 'decision', value: announcement }] },
      nodes: {
        ...workflow.status.nodes,
        wait: {
          ...workflow.status.nodes.wait,
          inputs: { parameters: [{ name: 'iacstack-approval-request', value: announcement }] },
        },
      },
    },
  };
  return { s, w };
}

export function reader(
  s: typeof stack,
  runs: (typeof workflow | ReturnType<typeof inlineFixture>['w'])[],
): Client {
  const a = authorizedReader();
  const base = prefix('ops');
  const c: Client = {
    ...a,
    base,
    call: async (path, method = 'GET') => {
      if (method !== 'GET') throw new Error('Read fixture only');
      if (path === base + resources.stack + '/agent') return s;
      if (path === '/apis/apps/v1/namespaces/platform/deployments/controller')
        return {
          metadata: { generation: 1 },
          spec: {
            replicas: 1,
            template: { spec: { containers: [{ name: 'controller', image }] } },
          },
          status: { observedGeneration: 1, replicas: 1, updatedReplicas: 1, readyReplicas: 1 },
        };
      if (path === '/apis/iacstack.io/v1alpha1' || path === '/apis/iacstack.io/v1beta1')
        return {
          groupVersion: path.slice('/apis/'.length),
          resources: ['v0.8.5', 'v0.8.7'].includes(c.scope.deployment.version)
            ? compositionResources.map((r) => ({ ...r, verbs: ['get', 'create'] }))
            : [
                ...Object.values(resources).map((name) => ({ name })),
                {
                  name: retryResource,
                  kind: retryKind,
                  namespaced: true,
                  verbs: ['get', 'create'],
                },
              ],
        };
      const root = '/apis/argoproj.io/v1alpha1/namespaces/ops/workflows';
      if (path.startsWith(root + '?')) return { metadata: {}, items: runs };
      const found = runs.find((w) => path === root + '/' + w.metadata.name);
      if (found) return found;
      const pods = '/api/v1/namespaces/ops/pods';
      const { name, uid } = runs[0].metadata;
      const p = {
        metadata: {
          ...pod.metadata,
          ownerReferences: [{ kind: 'Workflow', controller: true, name, uid }],
        },
      };
      if (path.startsWith(pods + '?')) return { metadata: {}, items: [p] };
      if (path === pods + '/plan-pod') return p;
      if (path === pods + '/plan-pod/log?container=main&tailLines=161&limitBytes=49153')
        return 'plan complete\n';
      throw new Error('Unexpected resource');
    },
    argo: async (path) => {
      if (
        runs.some(
          (w) =>
            path === '/artifact-files/ops/workflows/' + w.metadata.name + '/plan/outputs/review',
        )
      )
        return previewText;
      throw new Error('Unexpected artifact');
    },
  };
  return c;
}
