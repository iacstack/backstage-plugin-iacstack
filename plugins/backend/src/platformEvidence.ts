// Current identity and Controller-provided Outputs V2 assessments only.
import { z } from 'zod';
import { id, dns, label, requireThat } from './contract';
import { permit, supported, valid } from './access';
import { platformCapabilities } from './platform';
import { sha } from './publishing';

const positive = z.number().int().positive().safe();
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
const objectRef = z.object({
  namespace: label,
  name: dns,
  uid: id,
  generation: positive,
  deletionTimestamp: z.never().optional(),
});
type ObjectRef = z.infer<typeof objectRef>;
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
  ref: ObjectRef;
  capabilities: unknown;
  read091?: boolean;
  configRevision: string;
  allows: (action: 'requests.readImpact', ref: ObjectRef) => boolean;
};
function read(a: Authority, raw: unknown, now: number) {
  permit(a.allows('requests.readImpact', a.ref));
  const caps = platformCapabilities(a.capabilities, a.configRevision, now, a.read091);
  supported(caps.impact);
  const { metadata: m, status } = z
    .object({
      kind: z.literal('IaCStack'),
      apiVersion: z.enum(['iacstack.io/v1alpha1', 'iacstack.io/v1beta1']),
      metadata: objectRef,
      status: z.object({ dependencyImpactV2: z.unknown().optional() }),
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
  const view = read(a, raw, now).dependencyImpactV2;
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
