import { createHash } from 'node:crypto';
import { z } from 'zod';

export const apiVersion = 'iacstack.io/v1alpha1';
export class Failure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
export function requireThat(ok: unknown, status = 409, code = 'Stale'): asserts ok {
  if (!ok) throw new Failure(status, code);
}
export function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export const label = z
  .string()
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);
export const dns = z
  .string()
  .max(253)
  .refine((s) => s.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part)));
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const id = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/);
const timestamp = z.string().datetime({ offset: true });
export const metadata = z.object({
  name: dns,
  namespace: label,
  uid: id,
  resourceVersion: id,
  generation: z.number().int().positive().safe(),
  creationTimestamp: timestamp.optional(),
  deletionTimestamp: timestamp.nullish(),
  annotations: z.record(z.string(), z.string()).optional(),
  labels: z.record(z.string(), z.string()).optional(),
});
const condition = z.object({
  type: z.string(),
  status: z.string(),
  observedGeneration: z.number().optional(),
  reason: z.string().optional(),
  lastTransitionTime: timestamp.optional(),
});
export const previewBinding = z
  .object({
    sha256: digest,
    size: z.number().int().positive().max(262144),
    mediaType: z.literal('text/plain'),
    workflowUID: id,
  })
  .strict();
const capabilitiesSchema = z.object({
  version: z.literal('v1'),
  alias: label,
  engine: z.enum(['argo', 'tekton']),
  generation: z.number().int().positive().safe(),
  intentHash: digest,
  integrationHash: digest,
  claimProtocol: z.enum(['Disabled', 'LegacyPatch', 'ControllerClaimV1']),
  managedApproval: z.boolean().optional(),
  retry: z.boolean(),
  check: z.boolean(),
  reviewDigest: z.boolean(),
});
const gate = z.object({
  preview: previewBinding.optional(),
  pending: z.boolean(),
  workflow: label,
  workflowUID: id,
  intentHash: digest,
  artifact: label,
  artifactNodeID: dns,
  nodeID: dns,
  expiresAt: timestamp,
  planID: digest,
  required: z.array(label).max(6).default([]),
  recordName: dns,
});
const binding = z.object({ name: dns, uid: id, baseIntentHash: digest, overridesHash: digest });
const execution = z.object({
  closure: z.string().optional().catch('Unknown'),
  observationEndedAt: timestamp.optional(),
  retryEligible: z.boolean().optional().catch(undefined),
  retryBlockedReason: z.string().max(96).optional().catch('EvidenceUnavailable'),
  retryRequest: z.object({ name: dns, uid: id }).optional().catch(undefined),
  workflow: dns.optional(),
  workflowUID: id.optional(),
  intentHash: digest.optional(),
  integration: z
    .object({
      namespace: label.optional(),
      name: label.optional(),
      templateRef: label.optional(),
      serviceAccountName: label.optional(),
      authorizationRequired: z.boolean().optional(),
      approvalRequest: z.string().optional(),
      reviewDigest: z.boolean().optional(),
    })
    .optional(),
  sequence: z.number().optional(),
  attempt: z.number().optional(),
  phase: z.string().optional(),
  trigger: z.string().optional(),
  scheduledAt: timestamp.optional(),
  finishedAt: timestamp.optional(),
  result: z.string().optional(),
  reason: z.string().optional(),
  approvalState: z.string().optional(),
  approval: gate.optional().catch(undefined),
  authorization: z.string().optional(),
  intent: z
    .object({
      stack: dns,
      uid: id,
      namespace: label,
      generation: z.number(),
      revisionAnnotation: z.string().default(''),
      operation: z.string(),
      inputs: z.record(z.string(), z.string()).optional(),
      runRequest: binding.optional(),
    })
    .optional(),
  resolvedSource: z.object({ reference: z.string().optional() }).optional(),
  runRequest: binding.optional(),
});
const rule = z
  .object({
    enum: z.array(z.string()).min(1).max(16).optional(),
    pattern: z.string().min(1).max(128).optional(),
    maxLength: z.number().int().min(1).max(256).optional(),
  })
  .strict();
export const stackSchema = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal('IaCStack'),
  metadata,
  spec: z.object({
    workflowRef: z.object({ name: label }).optional(),
    sourceRef: z.object({
      repository: z.string(),
      path: z.string(),
      version: z.string().optional(),
    }),
    dependsOn: z.array(z.object({ name: dns })).default([]),
    inputs: z.record(z.string(), z.string()).default({}),
    allowedOverrides: z.record(z.string(), rule).default({}),
    suspend: z.boolean().default(false),
    lifecycle: z
      .object({ destroy: z.boolean().optional(), deletionPolicy: z.string().optional() })
      .optional(),
    reconciliation: z.object({ mode: z.string().optional() }).optional(),
  }),
  status: z
    .object({
      capabilities: capabilitiesSchema.optional().catch(undefined),
      conditions: z.array(condition).default([]),
      execution: execution.optional(),
      lastCheckTime: timestamp.optional(),
      lastSuccessTime: timestamp.optional(),
      lastDriftTime: timestamp.optional(),
      driftPending: z.boolean().optional(),
      lastReconcileRequest: z
        .object({
          uid: id,
          sequence: z.number(),
          acceptedAt: timestamp.optional(),
          workflow: dns.optional(),
        })
        .optional(),
      claim: z
        .object({ workflow: z.string(), intentHash: z.string(), authorization: z.string() })
        .optional(),
      result: z
        .object({
          reason: z.string().optional(),
          details: z.record(z.string(), z.string()).optional(),
        })
        .optional(),
    })
    .prefault({}),
});
export type Stack = z.infer<typeof stackSchema>;
export function capabilities(s: Stack) {
  const c = s.status.capabilities;
  if (
    c?.alias !== s.spec.workflowRef?.name ||
    c?.generation !== s.metadata.generation ||
    c?.engine !== 'argo' ||
    c.claimProtocol === 'Disabled'
  )
    return;
  return c;
}
export const stackRef = (s: Stack) => ({
  name: s.metadata.name,
  uid: s.metadata.uid,
  generation: s.metadata.generation,
  revisionAnnotation: s.metadata.annotations?.['iacstack.io/revision'] ?? '',
});
const states = new Map(
  Object.entries({
    Ready: 'ready',
    Reconciling: 'running',
    ExecutionWaiting: 'waiting',
    ReconcilePending: 'pending',
    Idle: 'idle',
    DriftDetected: 'drift',
    Failed: 'failed',
    ReconcileBlocked: 'blocked',
    Destroyed: 'destroyed',
  }),
);
export function code(s?: string) {
  return s && /^[A-Za-z0-9_.:-]{1,128}$/.test(s) ? s : undefined;
}
export function summary(s: Stack) {
  const { metadata: m, status: t, spec } = s,
    x = t.execution;
  const conditions = t.conditions.filter((c) => c.status === 'True');
  const c = conditions.find((v) => v.observedGeneration === m.generation) ?? conditions[0];
  const current =
    c?.observedGeneration === undefined ? undefined : c.observedGeneration === m.generation;
  let state = states.get(c?.type) ?? 'unknown';
  if (state === 'pending' && c.reason === 'Suspended') state = 'suspended';
  if (
    state === 'waiting' &&
    !x?.finishedAt &&
    x?.approval?.pending &&
    x.approvalState === 'Pending'
  )
    state = 'approval';
  const d = t.result?.details;
  const policy =
    x?.workflowUID &&
    d?.policyWorkflowUID === x.workflowUID &&
    ['Deny', 'AutoApply', 'RequireApproval'].includes(d.policyDecision)
      ? d.policyDecision
      : 'Unknown';
  return {
    namespace: m.namespace,
    name: m.name,
    uid: m.uid,
    generation: m.generation,
    state,
    condition: code(c?.type),
    reason: code(c?.reason),
    current,
    since: c?.lastTransitionTime,
    drift:
      current === false
        ? 'Stale'
        : state === 'drift' || t.driftPending === true
          ? 'Detected'
          : t.driftPending === false
            ? 'Not reported'
            : 'Unknown',
    driftPending: t.driftPending,
    workflow: spec.workflowRef?.name ?? x?.integration?.name,
    workflowName: x?.workflow,
    mode: spec.reconciliation?.mode ?? 'Continuous',
    lastCheck: t.lastCheckTime,
    lastSuccess: t.lastSuccessTime,
    policy,
    policyReason: policy === 'Unknown' ? undefined : code(t.result?.reason),
    approval: code(x?.approvalState),
    deadline: x?.approval?.expiresAt,
  };
}
export const slotSchema = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal('IaCStackReconcileRequest'),
  metadata,
  spec: z.object({ sequence: z.number().int().nonnegative().safe(), stackUID: id }),
});
export function slotView(s: Stack, raw: unknown) {
  const slot = slotSchema.parse(raw),
    m = slot.metadata,
    n = slot.spec.sequence,
    last = s.status.lastReconcileRequest,
    x = s.status.execution,
    row = summary(s);
  requireThat(
    !m.deletionTimestamp &&
      m.name === s.metadata.name &&
      m.namespace === s.metadata.namespace &&
      slot.spec.stackUID === s.metadata.uid &&
      n < Number.MAX_SAFE_INTEGER &&
      !(last?.uid === m.uid && last.sequence > n),
  );
  let state =
    n === 0 ? 'NotRequested' : last?.uid === m.uid && last.sequence === n ? 'Accepted' : 'Pending';
  if (state === 'Pending') {
    if (x && !x.finishedAt && x.workflow)
      state =
        x.workflowUID &&
        (x.trigger !== 'OnDemand' || last?.workflow === x.workflow) &&
        ['Pending', 'Running', 'Waiting', 'AuthorizationRequested', 'Applying'].includes(
          x.phase ?? '',
        )
          ? 'WaitingForExecution'
          : 'Unknown';
    else if (row.current && row.condition === 'ReconcilePending') {
      if (row.reason === 'Suspended') state = 'Suspended';
      if (['DependencyBlocked', 'DependencyCycle'].includes(row.reason ?? ''))
        state = 'WaitingForDependencies';
    }
  }
  return { state, uid: m.uid, version: m.resourceVersion, sequence: n, last };
}
export const runSchema = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal('IaCStackRunRequest'),
  metadata,
  spec: z.object({
    stackRef: z.object({
      uid: id,
      name: dns,
      generation: z.number(),
      revisionAnnotation: z.string().default(''),
    }),
  }),
  status: z
    .object({
      observedGeneration: z.number().optional(),
      stackRef: z
        .object({
          uid: id,
          name: dns,
          generation: z.number(),
          revisionAnnotation: z.string().default(''),
        })
        .optional(),
      phase: z.string().optional(),
      reason: z.string().optional(),
      sequence: z.number().optional(),
      attempt: z.number().optional(),
      workflow: z
        .object({ uid: id.optional(), namespace: label.optional(), name: dns.optional() })
        .optional(),
      intentHash: digest.optional(),
      acceptedAt: timestamp.optional(),
      startedAt: timestamp.optional(),
      finishedAt: timestamp.optional(),
    })
    .optional(),
});
export function requestView(s: Stack, item: unknown) {
  const { metadata: m, spec, status: t } = runSchema.parse(item);
  if (
    m.namespace !== s.metadata.namespace ||
    spec.stackRef.uid !== s.metadata.uid ||
    spec.stackRef.name !== s.metadata.name
  )
    return;
  const known =
    !!t?.phase &&
    t.observedGeneration === m.generation &&
    (!t.stackRef || hash(t.stackRef) === hash(spec.stackRef)) &&
    [
      'Pending',
      'WaitingForDependencies',
      'WaitingForExecution',
      'Accepted',
      'Running',
      'Succeeded',
      'Failed',
      'Rejected',
      'Blocked',
      'Expired',
      'Cancelled',
    ].includes(t.phase);
  return {
    name: m.name,
    uid: m.uid,
    created: m.creationTimestamp,
    phase: !t?.phase ? 'Pending' : known ? t.phase : 'Unknown',
    observed: known,
    ...(known
      ? {
          reason: code(t.reason),
          sequence: t.sequence,
          attempt: t.attempt,
          workflow: t.workflow,
          intentHash: t.intentHash,
          accepted: t.acceptedAt,
          started: t.startedAt,
          finished: t.finishedAt,
        }
      : {}),
  };
}
