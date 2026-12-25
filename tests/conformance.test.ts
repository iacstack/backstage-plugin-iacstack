import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { canonical, validMap } from '../plugins/backend/src/native';
import { stackSchema, observedDrift } from '../plugins/backend/src/contract';

test('pinned v1 inputs, canonical bytes and case inventory', () => {
  const root = join(import.meta.dirname, '..', 'conformance');
  const lock = JSON.parse(readFileSync(join(root, 'lock.json'), 'utf8'));
  assert.equal(lock.controller, '998e81bf152a6547951e86f1a42435c0e1dc8f71');
  const files = new Set<string>();
  function load(file: string, sha: string) {
    assert.ok(!files.has(file));
    files.add(file);
    const bytes = readFileSync(join(root, 'v1', file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha);
    return JSON.parse(bytes.toString('utf8'));
  }
  load('manifest.schema.json', lock.schema);
  const manifest = load('manifest.json', lock.manifest);
  assert.equal(manifest.schema, 'iacstack-conformance/v1');
  for (const c of manifest.cases) {
    const input = load(c.input, c.inputSHA256),
      expected = load(c.expected, c.expectedSHA256);
    if (c.proof !== 'offline') continue;
    assert.equal(validMap(input, c.operation === 'overrides'), expected.observation, c.input);
    if (expected.observation) assert.equal(canonical(input), expected.canonical);
  }
  const entries = readdirSync(join(root, 'v1'), { recursive: true, withFileTypes: true });
  assert.equal(entries.filter((e) => e.isFile()).length, files.size);
});
test('typed snapshots remain typed and missing inputs default to an object', () => {
  const inputs = {
    label: '007',
    enabled: false,
    replicas: 0,
    ports: [443, 8443],
    tags: { team: 'payments' },
  };
  const base = {
    apiVersion: 'iacstack.io/v1alpha1',
    kind: 'IaCStack',
    metadata: { name: 'web', namespace: 'lab', uid: 'a', resourceVersion: '1', generation: 1 },
    spec: { sourceRef: { repository: 'lab', path: 'web' } },
  };
  assert.deepEqual(stackSchema.parse(base).spec.inputs, {});
  const live = {
    ...base,
    spec: { ...base.spec, inputs, allowedOverrides: { enabled: { enum: [false, true] } } },
  };
  assert.deepEqual(stackSchema.parse(live).spec.inputs, inputs);
  assert.equal(
    stackSchema.safeParse({ ...live, spec: { ...live.spec, inputs: { x: null } } }).success,
    false,
  );
});

import { steps, evidence } from '../plugins/backend/src/evidence';
import type { Client } from '../plugins/backend/src/access';
import { stack } from './evidence-fixture';
test('Tekton task, step and log are scoped to one parent, child and pod', async () => {
  const s = structuredClone(stack);
  const spec = { tasks: [{ name: 'notify' }] };
  const x = s.status.execution!;
  x.sequence = 1;
  x.integration = {
    namespace: 'ops',
    engine: 'tekton',
    kind: 'PipelineRun',
    apiVersion: 'tekton.dev/v1',
    serviceAccountName: 'runner',
    sha256: createHash('sha256').update(canonical(spec)).digest('hex'),
  };
  const owned = (kind: string, name: string, uid: string) => [
    { apiVersion: 'tekton.dev/v1', kind, name, uid, controller: true },
  ];
  const parent = {
    apiVersion: 'tekton.dev/v1',
    kind: 'PipelineRun',
    metadata: {
      namespace: 'ops',
      uid: 'w',
      name: 'wf',
      annotations: {
        'iacstack.io/stack': 'agent',
        'iacstack.io/namespace': 'ops',
        'iacstack.io/uid': 's',
      },
    },
    spec: { pipelineSpec: spec, taskRunTemplate: { serviceAccountName: 'runner' } },
    status: {
      childReferences: [
        {
          kind: 'TaskRun',
          name: 'notify-1',
          uid: 'task',
          pipelineTaskName: 'notify',
          apiVersion: 'tekton.dev/v1',
        },
      ],
    },
  };
  const task = {
    apiVersion: 'tekton.dev/v1',
    kind: 'TaskRun',
    metadata: {
      namespace: 'ops',
      uid: 'task',
      name: 'notify-1',
      ownerReferences: owned('PipelineRun', 'wf', 'w'),
      labels: { 'tekton.dev/pipelineTask': 'notify' },
    },
    spec: { serviceAccountName: 'runner' },
    status: {
      conditions: [{ type: 'Succeeded', status: 'False' }],
      podName: 'pod',
      steps: [{ container: 'step-post' }],
    },
  };
  const pod = {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      namespace: 'ops',
      name: 'pod',
      uid: 'pod-id',
      ownerReferences: owned('TaskRun', 'notify-1', 'task'),
    },
    spec: { containers: [{ name: 'step-post' }] },
  };
  const c = {
    allowed: () => true,
    scope: { namespace: 'ops', workflowNamespaces: ['ops'], publishedLogs: ['notify'] },
    call: async (path: string) => {
      if (path.endsWith('/wf')) return parent;
      if (path.endsWith('/notify-1')) return task;
      if (path.endsWith('/pod')) return pod;
      if (path.includes('/log?container=step-post&')) return 'Notification unavailable';
      throw new Error('unexpected path');
    },
  } as unknown as Client;
  assert.equal((await steps(c, s, 'w'))[0].phase, 'Failed');
  assert.equal((await evidence(c, s, 'w', 'task')).content, 'Notification unavailable');
  task.status.steps.push({ container: 'step-prepare' });
  const split = await steps(c, s, 'w');
  assert.equal(split.length, 2);
  assert.equal(split[0].name, 'notify.step-post');
  assert.equal((await evidence(c, s, 'w', split[0].id)).content, 'Notification unavailable');
  await assert.rejects(evidence(c, s, 'w', 'task'));
  task.status.steps.push({ container: 'step-post' });
  await assert.rejects(steps(c, s, 'w'));
  task.status.steps.pop();
  task.metadata.uid = 'replaced';
  await assert.rejects(steps(c, s, 'w'));
});

test('drift observation requires matching closed receipt and fresh coverage', () => {
  const now = '2026-12-25T12:00:00Z',
    at = Date.parse(now),
    resolutionHash = 'a'.repeat(64);
  const s = stackSchema.parse({
    ...stack,
    spec: { ...stack.spec, reconciliation: { driftCheckInterval: '1h' } },
    status: {
      ...stack.status,
      observedGeneration: 1,
      capabilities: { ...stack.status.capabilities, check: true, resolutionHash },
      check: {
        phase: 'Succeeded',
        closure: 'Confirmed',
        uid: 'check',
        resolutionHash,
        reason: 'ChangesDetected',
        baseWorkflowUID: 'w',
        finishedAt: now,
      },
      driftObservation: {
        version: 'v1',
        reason: 'Confirmed',
        state: 'Detected',
        continuity: true,
        source: 'Check',
        stackUID: 's',
        observedGeneration: 1,
        evidenceUID: 'check',
        lastObservedAt: now,
        firstDetectedAt: '2026-12-24T10:00:00Z',
      },
    },
  });
  assert.equal(observedDrift(s, at), 'Detected');
  assert.equal(observedDrift(s, at + 3600000), 'Unknown');
  s.status.check = { phase: 'Reserved' };
  assert.equal(observedDrift(s, at), 'Unknown');
});

import { checkView, stackRef } from '../plugins/backend/src/contract';
test('check history requires a matching stack, receipt and confirmed closure', () => {
  const item = {
    apiVersion: stack.apiVersion,
    kind: 'IaCStackCheckRequest',
    metadata: { ...stack.metadata, name: 'inspect', uid: 'ticket' },
    spec: { operation: 'Check', stackRef: stackRef(stack) },
    status: {
      phase: 'Succeeded',
      reason: 'ChangesDetected',
      eventID: 'e'.repeat(64),
      observedGeneration: stack.metadata.generation,
      finishedAt: '2026-10-25T10:00:00Z',
      workflow: 'inspect',
      namespace: 'lab',
      workflowUID: 'native',
      closure: 'Confirmed',
    },
  };
  assert.equal(checkView(stack, item)?.phase, 'Succeeded');
  for (const status of [
    { eventID: '' },
    { observedGeneration: 0 },
    { closure: 'Unknown' },
    { workflowUID: undefined },
  ]) {
    assert.equal(
      checkView(stack, { ...item, status: { ...item.status, ...status } })?.phase,
      'Unknown',
    );
  }
  assert.equal(
    checkView(stack, {
      ...item,
      spec: { ...item.spec, stackRef: { ...stackRef(stack), uid: 'different' } },
    }),
    undefined,
  );
});

import { boundReview } from '../plugins/backend/src/contract';
test('schedule-only changes preserve the shared review, identity or closure changes invalidate it', () => {
  const bytes = readFileSync(join(import.meta.dirname, '../conformance/review-v1.json'));
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    'b785ee629d4f65e91b6f905891cc47ee85baa0dd54df56ebdaac06722c18a0f9',
  );
  const { resource, expected, clock } = JSON.parse(bytes.toString());
  assert.equal(Object.keys(expected).length, 6);
  for (const [key, want] of Object.entries(expected)) {
    const s = stackSchema.parse(resource);
    let now = Date.parse(clock);
    switch (key) {
      case 'expired':
        now += 3600000;
        break;
      case 'revision':
        s.metadata.annotations = { 'iacstack.io/revision': 'new' };
        break;
      case 'stale':
        s.metadata.generation++;
        break;
      case 'uid':
        s.metadata.uid = 'other';
        break;
      case 'terminal':
        s.status.execution!.finishedAt = '2026-12-25T11:59:59Z';
        break;
      case 'schedule':
        break;
      default:
        assert.fail(key);
    }
    assert.equal(boundReview(s, now), want, key);
  }
});

import { review } from '../plugins/backend/src/evidence';
import { currentGate, decisionSpec } from '../plugins/backend/src/commands';
test('Tekton review uses only a published preview and the live approval and plan children', async () => {
  const s = structuredClone(stack),
    x = s.status.execution!,
    g = x.approval!;
  const spec = { tasks: [{ name: 'plan' }, { name: 'gate' }] };
  const content = 'Review for the lab',
    sha256 = createHash('sha256').update(content).digest('hex');
  x.integration = {
    engine: 'tekton',
    kind: 'PipelineRun',
    apiVersion: 'tekton.dev/v1',
    namespace: 'ops',
    serviceAccountName: 'runner',
    sha256: createHash('sha256').update(canonical(spec)).digest('hex'),
    controllerClaim: true,
    reviewDigest: true,
  };
  x.sequence = 1;
  s.status.observedGeneration = 1;
  s.status.conditions = [
    { type: 'ExecutionWaiting', status: 'True', reason: 'Waiting', observedGeneration: 1 },
  ];
  Object.assign(s.status.capabilities!, { engine: 'tekton', reviewDigest: true });
  g.preview = {
    sha256,
    size: Buffer.byteLength(content),
    workflowUID: 'w',
    mediaType: 'text/plain',
  };
  g.artifact = 'plan';
  x.reviewBinding = {
    version: 'v1',
    state: 'Current',
    reason: 'Bound',
    stackUID: 's',
    sequence: 1,
    observedGeneration: 1,
    workflowUID: 'w',
    planID: g.planID,
    nodeID: g.nodeID,
    expiresAt: g.expiresAt,
  };
  const child = (custom: boolean) => {
    const name = custom ? 'gate' : 'plan',
      uid = custom ? 'wait' : 'plan',
      kind = custom ? 'CustomRun' : 'TaskRun',
      apiVersion = custom ? 'tekton.dev/v1beta1' : 'tekton.dev/v1';
    const metadata = {
      name,
      uid,
      namespace: 'ops',
      labels: { 'tekton.dev/pipelineTask': name },
      ownerReferences: [
        {
          apiVersion: 'tekton.dev/v1',
          name: 'wf',
          uid: 'w',
          kind: 'PipelineRun',
          controller: true,
        },
      ],
    };
    return {
      kind,
      apiVersion,
      metadata,
      spec: custom
        ? {
            serviceAccountName: 'runner',
            customRef: { kind: 'IaCStackApprovalGate', apiVersion: 'iacstack.io/v1alpha1' },
            params: [{ name: 'plan-id', value: g.planID }],
          }
        : { serviceAccountName: 'runner' },
      status: {
        conditions: [{ type: 'Succeeded', status: custom ? 'Unknown' : 'True' }],
        results: custom
          ? []
          : [
              { name: 'plan-id', value: g.planID },
              { name: 'decision', value: 'RequireApproval' },
            ],
      },
    };
  };
  const plan = child(false),
    gate = child(true);
  const parent = {
    kind: 'PipelineRun',
    apiVersion: 'tekton.dev/v1',
    metadata: {
      namespace: 'ops',
      name: 'wf',
      uid: 'w',
      annotations: {
        'iacstack.io/uid': 's',
        'iacstack.io/namespace': 'ops',
        'iacstack.io/stack': 'agent',
      },
    },
    spec: { taskRunTemplate: { serviceAccountName: 'runner' }, pipelineSpec: spec },
    status: {
      conditions: [{ type: 'Succeeded', status: 'Unknown' }],
      childReferences: [plan, gate].map(({ kind, metadata, apiVersion }) => ({
        name: metadata.name,
        uid: metadata.uid,
        pipelineTaskName: metadata.name,
        apiVersion,
        kind,
      })),
    },
  };
  const published = { stackUID: 's', workflowUID: 'w', planID: g.planID, content };
  const c = {
    allowed: () => true,
    scope: {
      cluster: 'lab',
      namespace: 'ops',
      workflowNamespaces: ['ops'],
      artifacts: ['plan'],
      tektonReviews: [published],
    },
    grant: { user: 'reviewer', targets: [{ name: 'agent', workflow: 'manual', values: {} }] },
    call: async (p: string) => {
      if (p.endsWith('/wf')) return parent;
      if (p.endsWith('/plan')) return plan;
      if (p.endsWith('/gate')) return gate;
      throw Error('unexpected read');
    },
  } as unknown as Client;
  assert.equal((await review(c, s, currentGate(s))).content, content);
  assert.equal(decisionSpec(s, g.planID, 'Approve', {}).reviewDigest, sha256);
  parent.status.conditions[0].status = 'False';
  await assert.rejects(review(c, s, g));
  parent.status.conditions[0].status = 'Unknown';
  published.content = 'changed';
  await assert.rejects(review(c, s, g));
  published.content = content;
  gate.status.conditions[0].status = 'True';
  await assert.rejects(review(c, s, g));
  gate.status.conditions[0].status = 'Unknown';
  plan.metadata.uid = 'different';
  await assert.rejects(review(c, s, g));
});
