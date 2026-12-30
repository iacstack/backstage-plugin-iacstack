import { supportsNativeBindings } from './versions';
import { z } from 'zod';
import { hash, id, summary, stackRef, type Stack } from './contract';
import { currentGate, eligible } from './commands';
import type { Client } from './access';
import { publications } from './publications';

// Controller 3234ab1 internal/controller/approval.go. Accepted is not Delivered.
function decision(s: Stack) {
  const x = s.status.execution,
    g = x?.approval;
  if (
    !x?.workflowUID ||
    !x.intentHash ||
    !g ||
    g.workflowUID !== x.workflowUID ||
    g.workflow !== x.workflow ||
    g.intentHash !== x.intentHash ||
    g.recordName !== 'approval-' + hash([s.metadata.uid, x.workflowUID, g.nodeID, g.planID])
  )
    return;
  if (x.approvalState === 'Expired') return 'Expired';
  if (x.approvalState !== 'Delivered' && x.approvalState !== 'Accepted') return;
  const record = z
    .object({
      recordName: z.literal(g.recordName),
      recordUID: id,
      planID: z.literal(g.planID),
      nodeID: z.literal(g.nodeID),
      workflowUID: z.literal(x.workflowUID),
      decision: z.enum(['Approve', 'Reject']),
      reviewDigest: g.preview ? z.literal(g.preview.sha256) : z.never().optional(),
    })
    .safeParse(x.acceptedApproval);
  if (
    !record.success ||
    (g.preview && g.preview.workflowUID !== x.workflowUID) ||
    (x.integration?.reviewDigest && !g.preview)
  )
    return;
  if (x.approvalState === 'Accepted') return 'Decision accepted';
  if (!g.pending) return record.data.decision === 'Approve' ? 'Approved' : 'Rejected';
}
export function projection(c: Client, s: Stack, raw: unknown) {
  const row = summary(s),
    x = s.status.execution,
    m = s.metadata,
    i = x?.intent;
  if (!row.current || m.deletionTimestamp || x?.observationEndedAt) return { state: 'unknown' };
  if (
    ['pending', 'blocked'].includes(row.state) &&
    ['DependencyBlocked', 'DependencyCycle'].includes(row.reason ?? '')
  )
    return {
      state: row.reason === 'DependencyCycle' ? 'Dependency cycle' : 'Waiting for dependency',
      since: row.since,
    };
  const bound =
    x?.sequence &&
    x.workflowUID &&
    x.workflow &&
    x.intentHash &&
    i &&
    i.generation === m.generation &&
    i.uid === m.uid &&
    i.stack === m.name &&
    i.namespace === m.namespace &&
    i.revisionAnnotation === stackRef(s).revisionAnnotation &&
    s.status.observedGeneration === m.generation;
  if (!bound)
    return {
      state: ['pending', 'blocked', 'suspended', 'idle'].includes(row.state)
        ? row.state
        : 'unknown',
    };
  let approval = decision(s);
  if (row.state === 'approval') {
    try {
      currentGate(s);
      approval = 'Pending';
    } catch {
      return { state: 'unknown' };
    }
  }
  let state = row.state;
  if (
    state === 'ready' &&
    (!x.finishedAt ||
      x.closure !== 'Confirmed' ||
      x.result !== 'Ready' ||
      x.phase !== 'Succeeded' ||
      !['Verified', 'NoChanges'].includes(x.reason ?? '') ||
      x.reason !== row.reason)
  )
    state = 'unknown';
  if (state === 'ready') state = x.reason === 'Verified' ? 'Verified' : 'No changes';
  if (state === 'running' && x.phase === 'Applying') state = 'Applying';
  if (state === 'running' && x.phase === 'AuthorizationRequested')
    state = 'Authorization requested';
  const outputs =
    state === 'Verified' &&
    supportsNativeBindings(c.scope.deployment.version) &&
    c.allowed('detail') &&
    c.allowed('execution') &&
    eligible(c, s, c.scope.deployment.version, 'publications')
      ? publications(s, raw)?.outputs
      : undefined;
  return {
    state,
    approval,
    attempt: x.sequence,
    policy: row.policy,
    since: row.since,
    outputs: outputs && 'values' in outputs ? outputs.values : undefined,
  };
}
