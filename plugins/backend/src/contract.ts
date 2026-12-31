import { createHash } from 'node:crypto';
import { z } from 'zod';
import { inputMap, inputValue } from './native';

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
  alias: dns,
  engine: z.enum(['argo', 'tekton']),
  generation: z.number().int().positive().safe(),
  intentHash: digest,
  integrationHash: digest,
  claimProtocol: z.enum(['Disabled', 'LegacyPatch', 'ControllerClaimV1']),
  managedApproval: z.boolean().optional(),
  retry: z.boolean(),
  check: z.boolean(),
  resolutionHash: digest.optional(),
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
      engine: z.string().optional(),
      kind: z.string().optional(),
      apiVersion: z.string().optional(),
      controllerClaim: z.boolean().optional(),
      sha256: digest.optional(),
      templateRef: dns.optional(),
      // Retain the frozen Argo mapping for evidence validation only.
      registration: z.unknown().optional(),
      intent: z.unknown().optional(),
      state: z.unknown().optional(),
      authorization: z.unknown().optional(),
      result: z.unknown().optional(),
      resolvedSource: z.unknown().optional(),
      serviceAccountName: dns.optional(),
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
  reviewBinding: z.unknown().optional(),
  acceptedApproval: z.unknown().optional(),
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
      inputs: inputMap.optional(),
      runRequest: binding.optional(),
    })
    .optional(),
  resolvedSource: z.object({ reference: z.string().optional() }).optional(),
  runRequest: binding.optional(),
});
const rule = z
  .object({
    enum: z.array(inputValue).min(1).max(16).optional(),
    pattern: z.string().min(1).max(128).optional(),
    maxLength: z.number().int().min(1).max(256).optional(),
  })
  .strict();
export const outputName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/);
const uniqueNames = (names: string[]) => new Set(names).size === names.length;
export const outputNames = z.array(outputName).max(32).refine(uniqueNames);
export const metadataNames = z
  .array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/))
  .max(32)
  .refine(uniqueNames);
export const inputRefs = z
  .record(outputName, z.object({ stack: dns, output: outputName }).strict())
  .refine((v) => Object.keys(v).length <= 32);
export const stackSchema = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal('IaCStack'),
  metadata,
  spec: z.object({
    pipelineRef: z.never().optional(),
    workflowRef: z.object({ name: dns }).optional(),
    sourceRef: z.object({
      repository: z.string(),
      path: z.string(),
      version: z.string().optional(),
    }),
    dependsOn: z.array(z.object({ name: dns })).default([]),
    inputs: inputMap.default({}),
    outputs: outputNames.optional(),
    executionData: metadataNames.optional(),
    inputRefs: inputRefs.optional(),
    allowedOverrides: z.record(z.string(), rule).default({}),
    suspend: z.boolean().default(false),
    lifecycle: z
      .object({ destroy: z.boolean().optional(), deletionPolicy: z.string().optional() })
      .optional(),
    reconciliation: z
      .object({
        mode: z.string().optional(),
        driftCheckInterval: z.string().optional(),
        driftCheckSchedule: z.unknown().optional(),
        driftCheckMode: z.string().optional(),
      })
      .optional(),
  }),
  status: z
    .object({
      observedGeneration: z.number().int().optional(),
      capabilities: capabilitiesSchema.optional().catch(undefined),
      conditions: z.array(condition).default([]),
      execution: execution.optional(),
      outputs: z.unknown().optional(),
      executionData: z.unknown().optional(),
      outputPublication: z.unknown().optional(),
      executionDataPublication: z.unknown().optional(),
      lastCheckTime: timestamp.optional(),
      lastSuccessTime: timestamp.optional(),
      lastDriftTime: timestamp.optional(),
      driftPending: z.boolean().optional(),
      driftObservation: z.unknown().optional(),
      check: z.unknown().optional(),
      lastReconcileRequest: z
        .object({
          uid: id,
          sequence: z.number(),
          acceptedAt: timestamp.optional(),
          workflow: dns.optional(),
        })
        .optional(),
      claim: z
        .object({
          workflow: z.string(),
          workflowUID: id.optional(),
          intentHash: z.string(),
          authorization: z.string(),
        })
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
// Normalize only the read projection. Approval, retry and provenance retain raw evidence.
const modulePath = z
  .string()
  .max(512)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/)
  .refine((path) => path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'));
const moduleSource = stackSchema.shape.spec.shape.sourceRef.extend({
  repository: z.string().min(1).max(512),
  path: modulePath,
  version: z.string().min(1).max(256).optional(),
});
const stack085 = stackSchema.extend({
  spec: stackSchema.shape.spec.extend({ sourceRef: moduleSource }),
});
const ref087 = z.object({ name: dns }).strict();
export const dualServedStack = stackSchema
  .extend({
    apiVersion: z.enum([apiVersion, 'iacstack.io/v1beta1']),
    spec: stackSchema.shape.spec
      .extend({
        workflowRef: ref087.optional(),
        pipelineRef: ref087.optional(),
        sourceRef: moduleSource.extend({
          path: z.union([modulePath, z.literal('.')]).default('.'),
        }),
      })
      .refine((s) => !(s.workflowRef && s.pipelineRef)),
  })
  .transform<Stack>(({ spec: { pipelineRef, ...spec }, ...rest }) => ({
    ...rest,
    apiVersion,
    spec: { ...spec, workflowRef: spec.workflowRef ?? pipelineRef },
  }));
export function stackReader(version: string) {
  if (version === 'v0.8.5') return stack085;
  if (version === 'v0.8.7') return dualServedStack;
  if (version === 'v0.6.0' || version === 'v0.8.0') return stackSchema;
  return z.never();
}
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
export function boundReview(s: Stack, now = Date.now()) {
  const { metadata: m, status: t } = s,
    x = t.execution,
    g = x?.approval;
  if (!x || !g || !x.intent) return false;
  if (x.reviewBinding === undefined) return x.intent.generation === m.generation;
  const b = z
    .object({
      version: z.literal('v1'),
      state: z.literal('Current'),
      reason: z.literal('Bound'),
      stackUID: id,
      sequence: z.number().int().positive().safe(),
      observedGeneration: z.number(),
      workflowUID: id,
      planID: digest,
      nodeID: dns,
      expiresAt: timestamp,
    })
    .safeParse(x.reviewBinding);
  return (
    b.success &&
    !m.deletionTimestamp &&
    !x.finishedAt &&
    g.pending &&
    x.phase === 'Waiting' &&
    x.approvalState === 'Pending' &&
    g.workflow === x.workflow &&
    g.intentHash === x.intentHash &&
    x.intent.stack === m.name &&
    x.intent.namespace === m.namespace &&
    !x.observationEndedAt &&
    !x.acceptedApproval &&
    x.intent.uid === m.uid &&
    x.intent.revisionAnnotation === stackRef(s).revisionAnnotation &&
    b.data.stackUID === m.uid &&
    b.data.sequence === x.sequence &&
    b.data.observedGeneration === m.generation &&
    t.observedGeneration === m.generation &&
    b.data.workflowUID === x.workflowUID &&
    g.workflowUID === x.workflowUID &&
    b.data.planID === g.planID &&
    b.data.nodeID === g.nodeID &&
    Date.parse(b.data.expiresAt) === Date.parse(g.expiresAt) &&
    Date.parse(g.expiresAt) > now &&
    t.conditions.some(
      (c) =>
        c.type === 'ExecutionWaiting' &&
        c.status === 'True' &&
        c.observedGeneration === m.generation &&
        c.reason === 'Waiting',
    )
  );
}
const observation = z.object({
  version: z.literal('v1'),
  state: z.enum(['Detected', 'InSync']),
  reason: z.literal('Confirmed'),
  source: z.enum(['Check', 'Reconcile']),
  observedGeneration: z.number().int().positive(),
  stackUID: id,
  evidenceUID: id,
  firstDetectedAt: timestamp.optional(),
  lastObservedAt: timestamp,
  continuity: z.boolean(),
});
const checkReceipt = z.object({
  uid: id,
  phase: z.literal('Succeeded'),
  closure: z.literal('Confirmed'),
  reason: z.enum(['ChangesDetected', 'NoChanges']),
  baseWorkflowUID: id,
  finishedAt: timestamp,
  resolutionHash: digest,
});

export function observedDrift(s: Stack, now = Date.now()) {
  const { metadata: m, status: t } = s,
    x = t.execution,
    i = x?.intent;
  const d = observation.safeParse(t.driftObservation);
  if (
    !d.success ||
    !x?.workflowUID ||
    !i ||
    m.deletionTimestamp ||
    m.generation !== t.observedGeneration ||
    d.data.stackUID !== m.uid ||
    d.data.observedGeneration !== m.generation ||
    i.uid !== m.uid ||
    i.namespace !== m.namespace ||
    i.stack !== m.name ||
    i.revisionAnnotation !== stackRef(s).revisionAnnotation ||
    z.object({ phase: z.literal('Reserved') }).safeParse(t.check).success
  )
    return 'Unknown';
  const v = d.data;
  if (v.source === 'Check') {
    const q = checkReceipt.safeParse(t.check);
    if (
      !q.success ||
      q.data.uid !== v.evidenceUID ||
      q.data.finishedAt !== v.lastObservedAt ||
      q.data.baseWorkflowUID !== x.workflowUID ||
      q.data.resolutionHash !== t.capabilities?.resolutionHash ||
      (q.data.reason === 'ChangesDetected') !== (v.state === 'Detected')
    )
      return 'Unknown';
  } else if (x.workflowUID !== v.evidenceUID || x.runRequest || i.runRequest) return 'Unknown';
  const last = Date.parse(v.lastObservedAt),
    first = Date.parse(v.firstDetectedAt ?? '');
  if (
    !Number.isFinite(last) ||
    last > now ||
    (v.state === 'Detected' && (!Number.isFinite(first) || first > last))
  )
    return 'Unknown';
  const interval = /^([1-9][0-9]{0,4})([smh])$/.exec(
    s.spec.reconciliation?.driftCheckInterval ?? '',
  );
  const ms = interval
    ? Number(interval[1]) * ({ s: 1000, m: 60000, h: 3600000 }[interval[2]] ?? 0)
    : 0;
  if (ms && now >= last + ms) return 'Unknown';
  return v.state;
}

function controls(s: Stack) {
  const x = s.status.execution,
    b = x?.integration,
    i = x?.intent,
    m = s.metadata,
    c = s.status.claim,
    r = s.spec.reconciliation;
  if (
    !x?.workflowUID ||
    !x.sequence ||
    !b ||
    !i ||
    i.uid !== m.uid ||
    i.stack !== m.name ||
    i.namespace !== m.namespace ||
    i.revisionAnnotation !== stackRef(s).revisionAnnotation ||
    m.generation !== s.status.observedGeneration
  )
    return;
  const engine =
    b.engine === 'tekton' && b.kind === 'PipelineRun' && b.apiVersion === 'tekton.dev/v1'
      ? 'Tekton'
      : !b.engine && b.templateRef
        ? 'Argo'
        : 'Unknown';
  const protocol =
    engine === 'Unknown'
      ? 'Unknown'
      : b.authorizationRequired === false
        ? 'Disabled'
        : b.controllerClaim
          ? 'ControllerClaimV1'
          : 'LegacyPatch';
  const claimed =
    protocol === 'ControllerClaimV1' &&
    c &&
    c.workflow === x.workflow &&
    c.workflowUID === x.workflowUID &&
    c.intentHash === x.intentHash &&
    x.authorization &&
    c.authorization === x.authorization;
  return {
    engine,
    protocol,
    claim: claimed ? 'Confirmed' : 'Unknown',
    review:
      x.reviewBinding === undefined
        ? 'Unknown'
        : boundReview(s) && x.approvalState === 'Pending'
          ? 'Current'
          : 'Unavailable',
    integrity: b.reviewDigest ? 'Digest required' : 'Unknown',
    observation: observedDrift(s),
    cadence: r?.driftCheckSchedule ? 'Cron' : r?.driftCheckInterval ? 'Interval' : 'Not configured',
    remediation:
      r?.driftCheckMode === 'ReadOnly'
        ? 'ReadOnly'
        : r?.driftCheckMode === 'Reconcile'
          ? 'Reconcile'
          : 'Unknown',
    executor: 'Unknown',
    verification:
      x.reason === 'Verified' && x.closure === 'Confirmed' && x.finishedAt
        ? x.finishedAt
        : 'Unknown',
  };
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
    x.approvalState === 'Pending' &&
    boundReview(s)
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
        : t.driftObservation !== undefined
          ? observedDrift(s)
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
    controls: controls(s),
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

const checkSchema = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal('IaCStackCheckRequest'),
  metadata,
  spec: z.object({ operation: z.literal('Check'), stackRef: runSchema.shape.spec.shape.stackRef }),
  status: z
    .object({
      phase: z.string().optional(),
      reason: z.string().optional(),
      closure: z.string().optional(),
      eventID: z.string().optional(),
      observedGeneration: z.number().optional(),
      acceptedAt: timestamp.optional(),
      finishedAt: timestamp.optional(),
      namespace: label.optional(),
      workflow: dns.optional(),
      workflowUID: id.optional(),
    })
    .optional(),
});

export function checkView(s: Stack, item: unknown) {
  const {
    metadata: m,
    spec: { stackRef: r },
    status: t,
  } = checkSchema.parse(item);
  if (
    m.namespace !== s.metadata.namespace ||
    r.uid !== s.metadata.uid ||
    r.name !== s.metadata.name
  )
    return;
  const base = { name: m.name, uid: m.uid, created: m.creationTimestamp, kind: 'Check' as const };
  if (!t?.phase) return { ...base, phase: 'Pending', observed: false };
  const complete =
    t.closure === 'Confirmed' && !!t.finishedAt && !!t.namespace && !!t.workflow && !!t.workflowUID;
  const valid =
    t.observedGeneration === m.generation &&
    /^[0-9a-f]{64}$/.test(t.eventID ?? '') &&
    (['Running', 'Waiting', 'Blocked', 'Rejected'].includes(t.phase) ||
      (complete &&
        (t.phase === 'Failed' ||
          (t.phase === 'Succeeded' && ['ChangesDetected', 'NoChanges'].includes(t.reason ?? '')))));
  if (!valid) return { ...base, phase: 'Unknown', observed: false };
  return {
    ...base,
    observed: true,
    phase: t.phase,
    reason: code(t.reason),
    accepted: t.acceptedAt,
    finished: t.finishedAt,
    workflow:
      t.workflowUID && t.workflow && t.namespace
        ? { namespace: t.namespace, name: t.workflow, uid: t.workflowUID }
        : undefined,
  };
}
