import type { InputValue } from './native';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  apiVersion,
  code,
  digest,
  dns,
  id,
  label,
  metadata,
  requireThat,
  Stack,
  stackRef,
} from './contract';
import { authorized, Client, permit, retryKind, retryResource } from './access';

// Mirror encoding/json.Marshal on the unstructured data used by execution.RetrySpec
// at ec20cee. Sort UTF-8 bytes (even integer-like map keys), keep nulls and
// escape HTML separators. Refuse lossy integers or malformed Unicode.
function wire(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(wire).join(',') + ']';
  if (v !== null && typeof v === 'object') {
    const map = v as Record<string, unknown>;
    const keys = Object.keys(map).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    return '{' + keys.map((k) => wire(k) + ':' + wire(map[k])).join(',') + '}';
  }
  requireThat(
    v === null ||
      typeof v === 'boolean' ||
      (typeof v === 'number' &&
        Number.isFinite(v) &&
        Math.abs(v) <= Number.MAX_SAFE_INTEGER &&
        !Object.is(v, -0)) ||
      (typeof v === 'string' && !/[\ud800-\udfff]/u.test(v)),
  );
  return JSON.stringify(v).replace(
    /[<>&\u2028\u2029]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}
export const retryDigest = (value: unknown) =>
  createHash('sha256').update(wire(value)).digest('hex');
const fields = [
  'intent',
  'baseIntent',
  'runRequest',
  'workflowRef',
  'integration',
  'resolvedSource',
  'binding',
  'pinnedReference',
  'triggerSchedule',
  'scheduledFor',
] as const;
const sequence = z.number().int().positive().safe();
const attempt = z.number().int().nonnegative().safe();
const identity = { workflow: label, workflowUID: id, intentHash: digest, sequence, attempt };
export const retryConfirmation = z.object({ ...identity, binding: digest }).strict();
const schema = z
  .object({
    ...identity,
    stackRef: z
      .object({
        name: dns,
        uid: id,
        generation: sequence,
        revisionAnnotation: z.string().max(4096),
      })
      .strict(),
    snapshotHash: digest,
    origin: z.string().regex(/^[a-zA-Z0-9_.:-]{1,64}$/),
    runRequestUID: z.union([id, z.literal('')]),
  })
  .strict();

export function retrySpec(s: Stack, raw: unknown, allowed: Record<string, InputValue[]>) {
  const x = s.status.execution,
    i = x?.intent,
    ref = stackRef(s);
  requireThat(
    x?.retryEligible === true &&
      x.closure === 'Confirmed' &&
      x.finishedAt &&
      !x.observationEndedAt &&
      x.retryBlockedReason === undefined &&
      i &&
      !s.metadata.deletionTimestamp &&
      !s.spec.lifecycle?.destroy &&
      !s.spec.suspend &&
      i.operation === 'apply' &&
      i.stack === ref.name &&
      i.namespace === s.metadata.namespace &&
      i.uid === ref.uid &&
      i.generation === ref.generation &&
      i.revisionAnnotation === ref.revisionAnnotation &&
      x.integration?.namespace &&
      x.integration.authorizationRequired !== false,
  );
  const run = z.record(z.string(), z.unknown()).parse(raw);
  const intent = z.object({ revisionAnnotation: z.string() }).parse(run.intent);
  requireThat(
    intent.revisionAnnotation === ref.revisionAnnotation &&
      run.workflowRef === s.spec.workflowRef?.name &&
      retryDigest(run.intent) === x.intentHash &&
      isDeepStrictEqual(i.runRequest, x.runRequest),
  );
  // Authorize the original effective target. Never fall back to today's
  // defaults or accept override data from the browser for a retry.
  for (const [key, choices] of Object.entries(allowed)) {
    permit(
      i.inputs &&
        Object.hasOwn(i.inputs, key) &&
        choices.some((choice) => isDeepStrictEqual(choice, i.inputs![key])),
    );
  }
  const snap = Object.fromEntries(fields.map((k) => [k, run[k] ?? null]));
  return schema.parse({
    stackRef: ref,
    workflow: x.workflow,
    workflowUID: x.workflowUID,
    intentHash: x.intentHash,
    sequence: x.sequence,
    attempt: x.attempt,
    origin: run.origin ?? run.trigger,
    snapshotHash: retryDigest(snap),
    runRequestUID: x.runRequest?.uid ?? '',
  });
}
export function retryIdentity(spec: z.infer<typeof schema>) {
  return retryConfirmation.parse({ ...z.object(identity).parse(spec), binding: retryDigest(spec) });
}
const status = z.object({
  closure: z.string().optional().catch('Unknown'),
  observedGeneration: sequence.optional(),
  phase: z.string().optional(),
  reason: z.string().optional(),
  sequence: sequence.optional(),
  attempt: attempt.optional(),
  workflow: label.optional(),
  workflowUID: id.optional(),
});
const record = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal(retryKind),
  metadata,
  spec: schema,
  status: status.optional(),
});
export const receipt = z.object({ name: dns, uid: id, binding: digest }).strict();
export async function readRetry(
  c: Client,
  s: Stack,
  ref: { name: string; uid?: string; binding?: string },
) {
  const name = dns.parse(ref.name);
  permit(
    c.allowed('execution') &&
      c.allowed('requests') &&
      name.startsWith('retry-') &&
      (await authorized(c, 'get', retryResource, name)),
  );
  const {
    metadata: m,
    spec,
    status: t,
  } = record.parse(await c.call(c.base + retryResource + '/' + name));
  requireThat(
    !m.deletionTimestamp &&
      m.namespace === s.metadata.namespace &&
      m.name === name &&
      name === 'retry-' + spec.workflow &&
      (!ref.uid || ref.uid === m.uid) &&
      (!ref.binding || retryDigest(spec) === ref.binding) &&
      spec.stackRef.name === s.metadata.name &&
      spec.stackRef.uid === s.metadata.uid,
  );
  const observed =
    t?.observedGeneration === m.generation &&
    t?.phase &&
    (t.phase !== 'Succeeded' || t.closure === 'Confirmed') &&
    ['Accepted', 'Running', 'Succeeded', 'Failed', 'Rejected', 'Blocked'].includes(t.phase);
  return {
    name,
    uid: m.uid,
    previousUID: spec.workflowUID,
    phase: !t?.phase ? 'Submitted' : observed ? t.phase : 'Unknown',
    ...(observed
      ? {
          reason: code(t.reason),
          sequence: t.sequence,
          attempt: t.attempt,
          workflow: t.workflow,
          workflowUID: t.workflowUID,
        }
      : {}),
  };
}
