import { createHash } from 'node:crypto';
import { z } from 'zod';
import { digest, id, stackRef, type Stack } from './contract';
import { canonical, publicKey, validMap, type InputValue } from './native';

const provenance = z.object({
  version: z.literal('v1'),
  uid: id,
  revision: z.string(),
  generation: z.number().int().positive().safe(),
  sequence: z.number().int().positive().safe(),
  workflowUID: id,
  intentHash: digest,
  observedAt: z.string().datetime({ offset: true }),
});
const output = provenance.extend({
  state: z.enum(['Fresh', 'Stale']),
  sha256: digest,
  definitionDigest: digest.nullish(),
});
const metadata = provenance.extend({ state: z.enum(['Collected', 'Unavailable']) });
const sha = (value: InputValue) => createHash('sha256').update(canonical(value)).digest('hex');

// Controller execution.DefinitionDigest uses the original, unprojected spec.
// Only scheduling and metadata collection edits may preserve an older receipt.
function definitionMatches(raw: unknown, expected?: string | null) {
  if (!expected || !raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const spec = structuredClone(raw) as Record<string, InputValue>;
  delete spec.executionData;
  const rec = spec.reconciliation;
  if (rec && typeof rec === 'object' && !Array.isArray(rec)) {
    for (const k of ['driftCheckInterval', 'driftCheckSchedule', 'driftCheckMode', 'retryPolicy'])
      delete rec[k];
    if (rec.mode === 'Continuous') delete rec.mode;
    if (!Object.keys(rec).length) delete spec.reconciliation;
  }
  return sha(spec) === expected;
}
function safe(
  values: unknown,
  names: string[],
  complete: boolean,
): values is Record<string, InputValue> {
  if (!validMap(values) || Buffer.byteLength(canonical(values)) > 2048) return false;
  const keys = Object.keys(values);
  return (!complete || keys.length === names.length) && keys.every((k) => names.includes(k));
}
// A declaration is not permission to display credentials in nested metadata.
function displayable(value: InputValue): boolean {
  if (typeof value === 'string')
    return !/^(?:AKIA|ASIA|gh[pousr]_|glpat-|Bearer |-----BEGIN)/i.test(value);
  if (Array.isArray(value)) return value.every(displayable);
  return (
    typeof value !== 'object' ||
    Object.entries(value).every(([k, v]) => publicKey(k) && displayable(v))
  );
}
function receipt(p: z.infer<typeof provenance>) {
  return {
    workflowUID: p.workflowUID,
    sequence: p.sequence,
    generation: p.generation,
    observedAt: p.observedAt,
  };
}
function baseOutputs(s: Stack, raw: unknown) {
  const names = s.spec.outputs;
  if (!names?.length) return;
  const declared = names.filter(publicKey);
  const p = output.safeParse(s.status.outputPublication);
  if (!p.success || p.data.uid !== s.metadata.uid) return { declared, state: 'Unavailable' };
  const pub = p.data,
    values = s.status.outputs;
  const source = receipt(pub);
  if (
    pub.state === 'Stale' ||
    pub.revision !== stackRef(s).revisionAnnotation ||
    (pub.generation !== s.metadata.generation &&
      !(pub.generation < s.metadata.generation && definitionMatches(raw, pub.definitionDigest)))
  )
    return { declared, state: 'Stale', source };
  if (!safe(values, names, true) || sha(values) !== pub.sha256 || !displayable(values))
    return { declared, state: 'Unverified' };
  return {
    declared,
    state: 'Fresh',
    source,
    values: Object.fromEntries(declared.map((k) => [k, values[k]])),
  };
}
function executionData(s: Stack) {
  const names = s.spec.executionData;
  if (!names?.length) return;
  const declared = names.filter(publicKey);
  const p = metadata.safeParse(s.status.executionDataPublication);
  if (!p.success || p.data.uid !== s.metadata.uid) return { declared, state: 'Unavailable' };
  const pub = p.data,
    values = s.status.executionData,
    attempt = s.status.execution;
  const source = receipt(pub);
  if (
    pub.sequence !== attempt?.sequence ||
    pub.workflowUID !== attempt.workflowUID ||
    pub.intentHash !== attempt.intentHash ||
    attempt.closure !== 'Confirmed' ||
    pub.generation !== attempt.intent?.generation ||
    pub.revision !== attempt.intent.revisionAnnotation
  )
    return { declared, state: 'Earlier attempt', source };
  if (pub.state === 'Unavailable' || !safe(values, names, false) || !displayable(values))
    return { declared, state: 'Unavailable', source };
  return {
    declared,
    state: 'Collected',
    source,
    values: Object.fromEntries(
      declared.filter((k) => Object.hasOwn(values, k)).map((k) => [k, values[k]]),
    ),
  };
}
export function publications(s: Stack, rawSpec: unknown) {
  if (!s.spec.outputs?.length && !s.spec.executionData?.length) return;
  return { outputs: baseOutputs(s, rawSpec), executionData: executionData(s) };
}
