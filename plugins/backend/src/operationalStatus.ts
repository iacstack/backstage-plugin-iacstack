import { z } from 'zod';
import { canonical, type InputValue } from './native';
import { createHash } from 'node:crypto';
import { hash } from './contract';

// Bounded display DTO only. Do not use in eligibility, action or grant checks.
const dimension = (...values: string[]) => z.enum(['Unknown', ...values]);
const view = z
  .object({
    version: z.literal('v1'),
    stackUID: z.string().min(1),
    observedGeneration: z.number().positive().int(),
    sequence: z.number().int().positive().safe().optional(),
    workflowUID: z.string().min(1).optional(),
    evidence: z.literal('Current'),
    status: dimension(
      'Blocked',
      'Queued',
      'Cancelled',
      'Failed',
      'Waiting for dependencies',
      'Suspended',
      'Waiting for window',
      'Idle',
      'Awaiting approval',
      'Destroyed',
      'Ready',
      'Awaiting authorization',
      'Applying',
      'Running',
    ),
    reason: dimension(
      'Accepted',
      'Applying',
      'ApprovalClosed',
      'AuthorizationRequested',
      'AuthorizationRequired',
      'BacklogLimit',
      'Cancelled',
      'Cancelling',
      'ChangesDetected',
      'Checking',
      'ChildBlocked',
      'ChildFailed',
      'ClaimRecorded',
      'ClaimRejected',
      'DecisionChanged',
      'DependencyBlocked',
      'DependencyCycle',
      'DriftDetected',
      'EvidenceUnavailable',
      'ExecutionActive',
      'ExecutionBlocked',
      'ExecutionFailed',
      'ExecutionIdentityMismatch',
      'ExecutionMissing',
      'ExecutionNameConflict',
      'ExecutionUnconfirmed',
      'Expired',
      'ExternalChange',
      'GrantExpired',
      'IntegrationChanged',
      'InvalidConfiguration',
      'InvalidDecision',
      'InvalidDefinition',
      'InvalidExecution',
      'InvalidExecutionContract',
      'InvalidIntent',
      'InvalidNativePhase',
      'InvalidProgress',
      'InvalidSubscription',
      'LostReservation',
      'ManualApproval',
      'MonitoringDisabled',
      'NoChanges',
      'NotStarted',
      'NotTechnicalFailure',
      'OnDemandIdle',
      'OutcomeUncertain',
      'OutputReferenceChanged',
      'PreviousExecutionFinished',
      'QueueFull',
      'Queued',
      'ReadOnlyDrift',
      'RequestTooLarge',
      'Reserved',
      'RetriesExhausted',
      'RetryRequestExists',
      'RetryScheduled',
      'ReviewRequired',
      'RunRequestCompleted',
      'RunRequestPending',
      'RunRequired',
      'RunSucceeded',
      'Running',
      'Scheduling',
      'StackDeleting',
      'StackNotFound',
      'Stale',
      'StaleAttempt',
      'StaleCheckEvidence',
      'StaleSource',
      'StaleTarget',
      'Submitting',
      'Suspended',
      'TeardownBlocked',
      'UnknownWorkflow',
      'UnresolvedTarget',
      'UnsafeCheckIdentity',
      'UnsupportedIntegration',
      'UnsupportedTarget',
      'Unverified',
      'Verified',
      'Waiting',
      'WaitingForDependencies',
      'WaitingForDriftRemediationWindow',
      'WaitingForExecution',
      'WaitingForReady',
      'WindowHandshakeRequired',
    ),
    owner: dimension('Operator', 'Controller', 'Reviewer', 'None', 'Workflow'),
    nextAction: dimension(
      'Verify outcome',
      'Wait',
      'View logs',
      'Check dependency',
      'None',
      'Review plan',
    ),
    phase: dimension(
      'Pending',
      'Running',
      'Waiting',
      'AuthorizationRequested',
      'Applying',
      'Succeeded',
      'Failed',
      'Blocked',
      'Cancelled',
    ),
    approval: dimension(
      'Pending',
      'Approved',
      'Rejected',
      'Expired',
      'Closed',
      'Invalid',
      'Decision changed',
      'NotApplicable',
    ),
    delivery: dimension('Pending', 'Confirmed', 'Closed', 'Expired', 'NotApplicable'),
    review: dimension('Current', 'Closed', 'Invalid', 'NotApplicable'),
    authorization: dimension('NotRequested', 'Requested', 'Claimed'),
    closure: dimension('Active', 'Confirmed'),
    effect: dimension('Verified', 'NoChanges', 'Destroyed', 'Uncertain'),
    retry: dimension('Available', 'Unavailable', 'Scheduled'),
    policy: dimension('Allowed', 'Review required', 'Denied'),
    outputs: dimension('Fresh', 'Unavailable', 'Stale'),
    comparison: dimension('Baseline', 'Changed', 'Unchanged'),
    executionData: dimension('Collected', 'Unavailable', 'Stale'),
    drift: dimension('Detected', 'InSync'),
    driftCondition: z.literal('DriftDetected').optional(),
  })
  .strict();
const fields = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const date = (v: unknown) =>
  typeof v === 'string' && z.iso.datetime({ offset: true }).safeParse(v).success
    ? Date.parse(v)
    : NaN;
function driftCurrent(
  s: Record<string, unknown>,
  x: Record<string, unknown>,
  raw: Record<string, unknown>,
  kind: unknown,
  v: z.infer<typeof view>,
  now: number,
) {
  if (v.drift === 'Unknown') return true;
  if (x.runRequest || x.invalidContract || (v.drift === 'Detected') !== !!v.driftCondition)
    return false;
  if (v.closure === 'Active')
    return v.drift === 'Detected' && (x.drift === true || kind === 'DriftDetected');
  const d = fields(s.driftObservation),
    rec = fields(fields(raw.spec).reconciliation),
    time = date(d.lastObservedAt),
    q = fields(s.check);
  if (
    d.version !== 'v1' ||
    d.reason !== 'Confirmed' ||
    d.stackUID !== v.stackUID ||
    d.observedGeneration !== v.observedGeneration ||
    d.state !== v.drift ||
    kind !== 'Ready' ||
    q.phase === 'Reserved' ||
    !(date(x.finishedAt) <= time && time <= now) ||
    rec.driftCheckSchedule
  )
    return false;
  if (rec.driftCheckInterval !== undefined) {
    const match = /^(\d+)(s|m|h)$/.exec(String(rec.driftCheckInterval));
    if (!match) return false;
    const period =
      Number(match[1]) * (match[2] === 's' ? 1000 : match[2] === 'm' ? 60000 : 3600000);
    if (period > 86400000 || now >= time + period) return false;
  }
  if (d.source === 'Reconcile')
    return d.evidenceUID === v.workflowUID && v.drift === 'InSync' && !s.driftPending;
  return (
    d.source === 'Check' &&
    !!d.evidenceUID &&
    q.uid === d.evidenceUID &&
    !!q.workflowUID &&
    q.baseWorkflowUID === x.workflowUID &&
    q.phase === 'Succeeded' &&
    q.closure === 'Confirmed' &&
    date(q.finishedAt) === time &&
    !!q.resolutionHash &&
    q.resolutionHash === fields(s.capabilities).resolutionHash &&
    q.reason === (v.drift === 'Detected' ? 'ChangesDetected' : 'NoChanges')
  );
}

export function operationalStatus(input: unknown, now = Date.now()) {
  const raw = fields(input),
    m = fields(raw.metadata),
    s = fields(raw.status),
    x = fields(s.execution),
    i = fields(x.intent);
  const unknown = { evidence: 'Unknown' } as const,
    stale = { evidence: 'Stale' } as const;
  if (s.observedGeneration !== undefined && m.generation !== s.observedGeneration) return stale;
  if (fields(s.summary).evidence === 'Stale') return stale;
  const parsed = view.safeParse(s.summary);
  if (!parsed.success || m.deletionTimestamp || !Array.isArray(s.conditions)) return unknown;
  const { version, stackUID, observedGeneration, sequence, workflowUID, driftCondition, ...v } =
    parsed.data;
  if (version !== 'v1' || (v.drift === 'Detected') !== !!driftCondition) return unknown;
  const active = s.conditions
    .map(fields)
    .filter((c) => c.status === 'True' && c.observedGeneration === m.generation);
  if (
    active.length !== 1 ||
    m.uid !== stackUID ||
    s.observedGeneration !== observedGeneration ||
    (sequence !== undefined && sequence !== x.sequence) ||
    (workflowUID !== undefined && workflowUID !== x.workflowUID)
  )
    return unknown;
  const c = active[0],
    created = date(m.creationTimestamp);
  if (created > now || date(c.lastTransitionTime) > now || x.invalidExecution || x.invalidContract)
    return unknown;
  // Project can publish a current condition before an attempt exists. Preserve
  // its vocabulary, but do not promote any execution dimension without a bound
  // attempt. A workflow UID with no valid envelope is stale, not a new verdict.
  if (!sequence || !workflowUID) {
    if (sequence || workflowUID || x.workflowUID || s.claim) return unknown;
    const noAttempt = [
      'phase',
      'closure',
      'effect',
      'review',
      'authorization',
      'retry',
      'policy',
      'outputs',
      'comparison',
      'executionData',
      'drift',
    ] as const;
    if (
      noAttempt.some((key) => v[key] !== 'Unknown') ||
      !['Unknown', 'NotApplicable'].includes(v.approval) ||
      v.approval !== v.delivery ||
      v.reason !== c.reason
    )
      return unknown;
    // The Controller owns the precedence. Restrict the allowed display to the
    // condition-level statuses that Project can emit without a valid attempt.
    const conditionOnly =
      (v.status === 'Waiting for dependencies' &&
        [
          'DependencyBlocked',
          'DependencyCycle',
          'OutputReferenceChanged',
          'WaitingForDependencies',
        ].includes(v.reason)) ||
      (v.status === 'Suspended' &&
        (c.reason === 'Suspended' || fields(raw.spec).suspend === true)) ||
      (v.status === 'Waiting for window' && c.reason === 'WaitingForDriftRemediationWindow') ||
      (v.status === 'Idle' && (c.type === 'Idle' || c.reason === 'MonitoringDisabled')) ||
      (v.status === 'Queued' &&
        (c.type === 'ReconcilePending' || ['Scheduling', 'Submitting'].includes(v.reason))) ||
      (v.status === 'Failed' && c.type === 'Failed') ||
      (v.status === 'Blocked' && c.type === 'ReconcileBlocked');
    if (!conditionOnly || v.nextAction === 'Review plan') return unknown;
    return {
      ...v,
      createdAt: Number.isFinite(created) ? new Date(created).toISOString() : undefined,
    };
  }
  if (
    !sequence ||
    !workflowUID ||
    i.uid !== m.uid ||
    i.stack !== m.name ||
    i.namespace !== m.namespace ||
    i.generation !== m.generation ||
    i.deleting ||
    i.operation !== 'apply' ||
    (i.revisionAnnotation ?? '') !== (fields(m.annotations)['iacstack.io/revision'] ?? '') ||
    !x.workflow ||
    !x.intentHash ||
    v.phase !== x.phase
  )
    return unknown;
  if (
    v.closure === 'Confirmed' &&
    (x.closure !== 'Confirmed' || !(date(x.finishedAt) <= now) || x.observationEndedAt)
  )
    return unknown;
  if (v.closure === 'Active' && (x.closure !== 'Active' || x.finishedAt || x.observationEndedAt))
    return unknown;
  if (
    v.status === 'Ready' &&
    (c.type !== 'Ready' || v.drift === 'Detected' || !['Verified', 'NoChanges'].includes(v.effect))
  )
    return unknown;
  if (
    ['Verified', 'NoChanges', 'Destroyed'].includes(v.effect) &&
    (v.closure !== 'Confirmed' ||
      x.phase !== 'Succeeded' ||
      x.reason !== (v.effect === 'Destroyed' ? 'Verified' : v.effect))
  )
    return unknown;
  // execution.AttemptIdentity hashes the frozen, unstructured intent, not spec.
  const digest = createHash('sha256')
    .update(canonical(i as InputValue))
    .digest('hex');
  const suffix = '-' + digest.slice(0, 16) + '-' + sequence;
  if (
    digest !== x.intentHash ||
    typeof m.name !== 'string' ||
    m.name
      .replaceAll('.', '-')
      .slice(0, 63 - suffix.length)
      .replace(/-+$/, '') +
      suffix !==
      x.workflow
  )
    return unknown;
  const a = fields(x.acceptedApproval),
    gate = fields(x.approval),
    claim = fields(s.claim),
    grant = fields(x.grant);
  if (
    (v.status === 'Awaiting approval' &&
      (v.approval !== 'Pending' || v.owner !== 'Reviewer' || v.nextAction !== 'Review plan')) ||
    (v.nextAction === 'Review plan' && v.status !== 'Awaiting approval') ||
    (v.status === 'Awaiting authorization' && v.authorization !== 'Requested') ||
    (v.status === 'Applying' && x.phase !== 'Applying') ||
    (v.status === 'Failed' && c.type !== 'Failed') ||
    (v.status === 'Ready' && s.claim && v.authorization !== 'Claimed') ||
    (v.authorization === 'NotRequested' &&
      (s.claim || x.authorization || x.phase === 'AuthorizationRequested')) ||
    (v.approval === 'NotApplicable' &&
      (x.approval || x.acceptedApproval || x.approvalState || x.approvalExpected)) ||
    (v.reason !== 'Unknown' &&
      v.reason !== c.reason &&
      !['InvalidDecision', 'DecisionChanged', 'DriftDetected'].includes(v.reason))
  )
    return unknown;
  const b = fields(x.reviewBinding);
  if (
    v.approval === 'Pending' &&
    (b.workflowUID !== workflowUID ||
      b.nodeID !== gate.nodeID ||
      b.planID !== gate.planID ||
      b.sequence !== sequence ||
      b.stackUID !== stackUID ||
      b.observedGeneration !== observedGeneration ||
      date(b.expiresAt) !== date(gate.expiresAt) ||
      gate.workflow !== x.workflow ||
      gate.intentHash !== x.intentHash ||
      gate.workflowUID !== x.workflowUID ||
      gate.recordName !== 'approval-' + hash([m.uid, workflowUID, gate.nodeID, gate.planID]))
  )
    return unknown;
  if (v.approval === 'Pending' || v.delivery === 'Pending') {
    if (!(date(gate.expiresAt) > now)) return stale;
    if (!gate.pending || x.phase !== 'Waiting' || v.closure !== 'Active') return unknown;
  }
  if (
    v.approval === 'Pending' &&
    (x.approvalState !== 'Pending' ||
      x.acceptedApproval ||
      v.review !== 'Current' ||
      fields(x.reviewBinding).state !== 'Current')
  )
    return unknown;
  if (v.approval === 'Approved' || v.approval === 'Rejected') {
    if (
      !a.recordUID ||
      a.recordName !== gate.recordName ||
      gate.recordName !== 'approval-' + hash([m.uid, workflowUID, gate.nodeID, gate.planID]) ||
      a.workflowUID !== workflowUID ||
      gate.workflowUID !== workflowUID ||
      gate.workflow !== x.workflow ||
      gate.intentHash !== x.intentHash ||
      !a.nodeID ||
      a.nodeID !== gate.nodeID ||
      !a.planID ||
      a.planID !== gate.planID ||
      a.reviewDigest !== fields(gate.preview).sha256 ||
      a.decision !== (v.approval === 'Approved' ? 'Approve' : 'Reject')
    )
      return unknown;
  } else if (v.delivery === 'Confirmed' || v.delivery === 'Pending') return unknown;
  if (
    v.delivery === 'Confirmed' &&
    (x.approvalState !== 'Delivered' ||
      gate.pending ||
      !(date(x.approvalDeliveredAt) <= now && date(x.approvalDeliveredAt) < date(gate.expiresAt)))
  )
    return unknown;
  if (v.delivery === 'Pending' && x.approvalState !== 'Accepted') return unknown;
  if (
    v.authorization === 'Claimed' &&
    (!x.authorization ||
      claim.authorization !== x.authorization ||
      claim.workflow !== x.workflow ||
      claim.intentHash !== x.intentHash ||
      (fields(x.integration).controllerClaim === true &&
        (!claim.uid ||
          claim.workflowUID !== workflowUID ||
          grant.token !== x.authorization ||
          !grant.id ||
          claim.grantID !== grant.id ||
          !(date(claim.acceptedAt) <= now && date(claim.acceptedAt) < date(grant.expiresAt)))))
  )
    return unknown;
  if (
    (v.authorization === 'Requested' && x.phase !== 'AuthorizationRequested') ||
    (v.retry === 'Scheduled' && c.reason !== 'RetryScheduled')
  )
    return unknown;
  const result = fields(fields(s.result).details);
  if (
    v.policy !== 'Unknown' &&
    (result.policyWorkflowUID !== workflowUID ||
      (
        { AutoApply: 'Allowed', RequireApproval: 'Review required', Deny: 'Denied' } as Record<
          string,
          string
        >
      )[String(result.policyDecision)] !== v.policy)
  )
    return unknown;
  if (
    v.retry === 'Available' &&
    (!x.retryEligible ||
      x.retryBlockedReason ||
      x.reason !== 'ExecutionFailed' ||
      v.closure !== 'Confirmed' ||
      s.claim)
  )
    return unknown;
  for (const key of ['outputs', 'executionData'] as const) {
    const pub = fields(
      key === 'outputs' ? (s.outputContractV2 ?? s.outputPublication) : s.executionDataPublication,
    );
    const modern = key === 'outputs' && !!s.outputContractV2;
    if (
      ['Fresh', 'Collected'].includes(v[key]) &&
      ((modern ? pub.producerUID : pub.uid) !== stackUID ||
        pub.sequence !== sequence ||
        pub.workflowUID !== workflowUID ||
        pub.intentHash !== x.intentHash ||
        (modern ? pub.freshness : pub.state) !== v[key] ||
        (modern && pub.revision !== hash(fields(m.annotations)['iacstack.io/revision'] ?? '')))
    )
      return unknown;
  }
  if (
    v.comparison !== 'Unknown' &&
    (v.outputs !== 'Fresh' || fields(s.outputContractV2).comparison !== v.comparison)
  )
    return unknown;
  if (!driftCurrent(s, x, raw, c.type, parsed.data, now)) v.drift = 'Unknown';
  return {
    ...v,
    createdAt: Number.isFinite(created) ? new Date(created).toISOString() : undefined,
  };
}
