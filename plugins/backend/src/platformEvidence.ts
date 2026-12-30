// Read-only Controller RFC 013 receipts and impact. Never retain windows in
// the delivery journal or substitute the current attempt for a missing receipt.
import { z } from 'zod';
import { id, dns, label, hash, requireThat } from './contract';
import { permit, supported, valid } from './access';
import { platformCapabilities } from './platform';
import { sha } from './publishing';

const positive = z.number().int().positive().safe();
const index = z.number().int().nonnegative().safe();
const time = z.iso.datetime();
const artifact = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const binding = z.object({
  namespace: label,
  name: label,
  uid: id,
  childID: label,
  templateCommit: sha,
  templateDigest: artifact,
  templateVersion: id,
  renderDigest: id.optional(),
});
const attempt = z.object({
  id: z.string().regex(/^(run-[1-9][0-9]*|check-[A-Za-z0-9_.-]{1,128})$/),
  ordinal: positive,
  sequence: positive.optional(),
  attempt: index.optional(),
  baseSequence: index.optional(),
  operation: id.optional(),
  trigger: id.optional(),
  engine: z.enum(['argo', 'tekton']).optional(),
  generation: positive.optional(),
  closure: z.enum(['Confirmed', 'Unknown', 'NotStarted']).optional(),
  outcome: id.optional(),
  reason: id.optional(),
  revision: id.optional(),
  resolvedRevision: z.union([sha, artifact]).optional(),
  scheduledAt: time.optional(),
  startedAt: time.optional(),
  finishedAt: time.optional(),
  observationEndedAt: time.optional(),
  recordedAt: time,
  expiresAt: time,
  composition: binding.optional(),
  partial: z.boolean().optional(),
  nativePhase: id.optional(),
  nativeRef: z.object({ kind: id, namespace: label, name: dns, uid: id }).optional(),
  policy: z.object({ decision: id }).optional(),
  approvalRef: z.object({ decision: id }).optional(),
});
const history = z.object({
  schema: z.literal('iacstack.io/history/v1'),
  stackUID: id,
  nextOrdinal: positive,
  evictedThrough: index.optional(),
  coverageStartedAt: time.optional(),
  partial: z.boolean().optional(),
  items: z.array(attempt).max(32).default([]),
});
const objectRef = z.object({
  namespace: label,
  name: dns,
  uid: id,
  generation: positive,
  deletionTimestamp: z.never().optional(),
});
type ObjectRef = z.infer<typeof objectRef>;
// 18f993b internal/controller/history.go freezeParent. This live binding is
// only an identity check. The receipt's own frozen revision still has to match.
export function childBinding(raw: unknown, expected: ObjectRef, owner: z.infer<typeof binding>) {
  const m = z
    .object({
      kind: z.literal('IaCStack'),
      metadata: objectRef.extend({
        annotations: z.record(z.string(), z.string()),
      }),
    })
    .parse(raw).metadata;
  requireThat(
    expected.namespace === owner.namespace &&
      m.namespace === expected.namespace &&
      expected.name === m.name &&
      expected.uid === m.uid &&
      expected.generation === m.generation,
    409,
    'IdentityChanged',
  );
  for (const k of [
    'name',
    'uid',
    'childID',
    'templateVersion',
    'templateCommit',
    'templateDigest',
    'renderDigest',
  ] as const)
    requireThat(!!owner[k] && m.annotations['iacstack.io/composition-' + k] === owner[k]);
  return binding.parse(owner);
}
type Authority = {
  scope: string; // authenticated tenant, principal, grant, request and destination binding
  ref: ObjectRef;
  parent?: z.infer<typeof binding>;
  capabilities: unknown;
  configRevision: string;
  allows: (action: 'requests.readImpact' | 'requests.readAttempts', ref: ObjectRef) => boolean;
};
function read(
  a: Authority,
  raw: unknown,
  action: 'requests.readImpact' | 'requests.readAttempts',
  now: number,
) {
  permit(a.allows(action, a.ref));
  const caps = platformCapabilities(a.capabilities, a.configRevision, now);
  supported(action === 'requests.readImpact' ? caps.impact : caps.attempts);
  const { metadata: m, status } = z
    .object({
      kind: z.literal('IaCStack'),
      apiVersion: z.enum(['iacstack.io/v1alpha1', 'iacstack.io/v1beta1']),
      metadata: objectRef,
      status: z.record(z.string(), z.unknown()),
    })
    .parse(raw);
  requireThat(
    m.uid === a.ref.uid && m.name === a.ref.name && m.namespace === a.ref.namespace,
    409,
    'IdentityChanged',
  );
  requireThat(m.generation === a.ref.generation);
  return status;
}
const query = z
  .object({
    limit: positive.max(32).default(10),
    cursor: z
      .string()
      .regex(/^v1\.[a-f0-9]{64}$/)
      .optional(),
    handle: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

export function retainedAttempts(a: Authority, raw: unknown, options: unknown, now = Date.now()) {
  const window = read(a, raw, 'requests.readAttempts', now).executionHistory;
  if (!window) return { availability: 'Unavailable' as const, items: [] };
  const w = history.parse(window);
  if (a.parent) requireThat(a.parent.namespace === a.ref.namespace);
  requireThat(w.stackUID === a.ref.uid, 409, 'IdentityChanged');
  valid(Buffer.byteLength(JSON.stringify(window)) <= 49152);
  const { limit, cursor, handle } = query.parse(options);
  const seen = new Set<string>(),
    ordinals = new Set<number>();
  let expired = false;
  const items = w.items
    .flatMap((r) => {
      requireThat(
        !seen.has(r.id) &&
          !ordinals.has(r.ordinal) &&
          r.ordinal < w.nextOrdinal &&
          r.ordinal > (w.evictedThrough ?? 0) &&
          Date.parse(r.expiresAt) > Date.parse(r.recordedAt) &&
          (r.sequence === undefined || !r.id.startsWith('run-') || r.id === 'run-' + r.sequence),
      );
      seen.add(r.id);
      ordinals.add(r.ordinal);
      const b = r.composition,
        p = a.parent;
      if (
        p
          ? !b ||
            b.uid !== p.uid ||
            b.childID !== p.childID ||
            b.name !== p.name ||
            b.namespace !== p.namespace ||
            b.templateDigest !== p.templateDigest ||
            b.templateVersion !== p.templateVersion ||
            b.templateCommit !== p.templateCommit ||
            b.renderDigest !== p.renderDigest
          : !!b
      )
        return [];
      const key = hash([a.scope, a.ref.uid, p, r.id]);
      if (Date.parse(r.expiresAt) <= now) {
        if (!handle || key === handle) expired = true;
        return [];
      }
      if (handle && key !== handle) return [];
      return [
        {
          handle: key,
          ordinal: r.ordinal,
          sequence: r.sequence,
          attempt: r.attempt,
          operation: r.operation,
          trigger: r.trigger,
          engine: r.engine,
          generation: r.generation,
          closure: r.closure,
          outcome: r.outcome,
          reason: r.reason,
          revision: r.resolvedRevision ?? r.revision,
          startedAt: r.startedAt,
          finishedAt: r.finishedAt,
          observationEndedAt: r.observationEndedAt,
          recordedAt: r.recordedAt,
          expiresAt: r.expiresAt,
          partial: r.partial,
          policy: r.policy?.decision,
          approval: r.approvalRef?.decision,
          nativePhase: r.nativePhase,
          execution: r.nativeRef && hash([a.scope, r.nativeRef.uid]),
        },
      ];
    })
    .sort((l, r) => Date.parse(r.recordedAt) - Date.parse(l.recordedAt) || r.ordinal - l.ordinal);
  // Recompute from the currently authorized immutable page. This is a locator,
  // never a grant. Expiry, eviction and any change to the binding invalidate it.
  const revision = hash([a.scope, a.ref, a.parent, w, limit, items.map((i) => i.handle)]);
  const after = (key: string) => 'v1.' + hash([revision, key]);
  const start = cursor ? items.findIndex((i) => after(i.handle) === cursor) + 1 : 0;
  requireThat(!cursor || start > 0, 409, 'PageChanged');
  const page = items.slice(start, start + limit);
  return {
    availability: page.length ? 'Available' : expired ? 'Expired' : 'Unavailable',
    items: page,
    partial: !!w.partial,
    evictedThrough: w.evictedThrough,
    coverageStartedAt: w.coverageStartedAt,
    nextCursor: start + limit < items.length ? after(page[page.length - 1].handle) : undefined,
  };
}
const impact = z.object({
  sourceUID: id.optional(),
  sourceName: dns,
  sourceSequence: positive.optional(),
  sourceRevision: id.optional(),
  targetUID: id,
  targetGeneration: positive,
  assessment: z.enum([
    'NotSubscribed',
    'Affected',
    'TypeChanged',
    'Unchanged',
    'Unknown',
    'Baseline',
    'Stale',
    'UnsupportedProfile',
    'StaleTarget',
    'StaleSource',
    'Possible',
  ]),
  reason: id.optional(),
  checkState: id.optional(),
  observedAt: time.optional(),
  eventDigest: id.optional(),
  changedKeys: z.array(id).max(32).optional(),
});
const assessment = z.object({
  schema: z.literal('iacstack.io/impact/v2'),
  items: z.array(impact).max(32),
  partial: z.boolean().optional(),
});
// The caller supplies the separately authorized, verified producer observation.
// A missing edge says nothing about exposure. Requested needs independent proof.
export function selectiveImpact(
  a: Authority,
  raw: unknown,
  source: { ref: ObjectRef; sequence?: number; revision?: string; eventDigest?: string },
  now = Date.now(),
) {
  permit(source.ref.namespace === a.ref.namespace && a.allows('requests.readImpact', source.ref));
  const view = read(a, raw, 'requests.readImpact', now).dependencyImpactV2;
  if (!view) return { assessment: 'Unknown' };
  valid(Buffer.byteLength(JSON.stringify(view)) <= 16384);
  const parsed = assessment.parse(view);
  const rows = parsed.items.filter(
    (i) =>
      i.sourceUID === source.ref.uid &&
      i.sourceName === source.ref.name &&
      i.targetUID === a.ref.uid &&
      i.targetGeneration === a.ref.generation,
  );
  if (rows.length !== 1) return { assessment: 'Unknown', partial: parsed.partial };
  const i = rows[0];
  // Unsubscribed edges and unavailable publications may have no event at all.
  if (!i.sourceRevision && !i.sourceSequence && !i.eventDigest) {
    return {
      assessment: ['NotSubscribed', 'Stale'].includes(i.assessment) ? i.assessment : 'Unknown',
      reason: i.reason,
      partial: parsed.partial,
    };
  }
  if (
    !source.sequence ||
    !source.revision ||
    i.sourceRevision !== source.revision ||
    i.sourceSequence !== source.sequence ||
    i.eventDigest !== source.eventDigest
  )
    return { assessment: 'Stale' };
  return {
    assessment: i.assessment,
    reason: i.reason,
    revision: i.sourceRevision,
    sequence: i.sourceSequence,
    changedKeys: i.changedKeys,
    observedAt: i.observedAt,
    partial: parsed.partial,
    stale:
      !i.observedAt || now - Date.parse(i.observedAt) >= 300000 || Date.parse(i.observedAt) > now,
    checkState: i.checkState === 'NotRequested' ? i.checkState : undefined,
  };
}
