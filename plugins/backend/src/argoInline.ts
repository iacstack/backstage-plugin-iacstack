import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  digest,
  dns,
  id,
  label,
  requireThat,
  type Stack,
  outputNames,
  outputName,
  inputRefs,
  metadataNames,
} from './contract';
import { canonical, inputMap, type InputValue } from './native';

const registration = z
  .object({
    stackNamespace: label,
    templateUID: id,
    accountUID: id,
    digest,
  })
  .strict();

// The Argo adapter persists templateRef in its snapshot, even on an inline run.
const snapshot = z
  .object({
    engine: z.literal('argo').optional(),
    namespace: label,
    templateRef: dns,
    serviceAccountName: dns,
    intent: dns,
    state: dns,
    result: dns,
    authorization: dns,
    resolvedSource: dns,
    approvalRequest: dns,
    controllerClaim: z.literal(true),
    reviewDigest: z.literal(true),
    registration,
  })
  .strict();

const nativeIntent = z
  .object({
    namespace: label,
    stack: dns,
    uid: id,
    generation: z.number().positive().int().safe(),
    operation: z.enum(['apply', 'destroy']),
    deleting: z.boolean(),
    revisionAnnotation: z.string(),
    workflowRef: z.object({ name: dns }).strict(),
    sourceRef: z
      .object({
        repository: z.string().min(1),
        path: z.string().min(1),
        version: z.string().min(1),
      })
      .strict(),
    inputs: inputMap,
    outputs: outputNames.optional(),
    executionData: metadataNames.optional(),
    inputRefs: inputRefs.optional(),
    inputRefProvenance: z
      .record(
        outputName,
        z
          .object({
            stack: dns,
            output: outputName,
            uid: id,
            workflowUID: id,
            generation: z.number().int().positive().safe(),
            sequence: z.number().int().positive().safe(),
            revision: z.string(),
            intentHash: digest,
            sha256: digest,
          })
          .strict(),
      )
      .optional(),
    runRequest: z
      .object({ name: dns, uid: id, baseIntentHash: digest, overridesHash: digest })
      .strict()
      .optional(),
  })
  .strict();

type JsonObject = Record<string, unknown>;
function object(v: unknown): v is JsonObject {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function dropEmpty(o: JsonObject, ...keys: string[]) {
  for (const key of keys) {
    const value = o[key];
    if (object(value) && !Object.keys(value).length) delete o[key];
  }
}
function wireDigest(value: JsonObject) {
  return createHash('sha256')
    .update(canonical(value as InputValue))
    .digest('hex');
}

// Mirror argo.TemplateDigest on the complete wire spec. Schema projections
// discard fields. Only the defaults normalized by the frozen adapter may go.
function inlineDigest(spec: JsonObject, intent: string) {
  const original = structuredClone(spec);
  if (original.shutdown === 'Terminate') delete original.shutdown;
  original.arguments = { parameters: [{ name: intent }] };
  const templates = original.templates;
  requireThat(
    typeof original.entrypoint === 'string' &&
      original.entrypoint &&
      Array.isArray(templates) &&
      templates.some((t) => t?.name === original.entrypoint),
  );
  for (const t of templates) {
    requireThat(object(t));
    dropEmpty(t, 'metadata', 'inputs', 'outputs');
    if (object(t.container)) {
      if (t.container.name === '') delete t.container.name;
      dropEmpty(t.container, 'resources');
    }
    if (Array.isArray(t.steps))
      for (const group of t.steps) {
        requireThat(Array.isArray(group));
        for (const step of group) if (object(step)) dropEmpty(step, 'arguments');
      }
  }
  if (Array.isArray(original.volumeClaimTemplates)) {
    for (const claim of original.volumeClaimTemplates)
      if (object(claim)) dropEmpty(claim, 'status');
  }
  return wireDigest(original);
}

const inline = z.object({
  apiVersion: z.literal('argoproj.io/v1alpha1'),
  kind: z.literal('Workflow'),
  spec: z.object({
    serviceAccountName: dns,
    arguments: z
      .object({
        parameters: z.tuple([
          z
            .object({
              name: dns,
              value: z
                .string()
                .min(1)
                .refine((v) => Buffer.byteLength(v) <= 65536),
            })
            .strict(),
        ]),
      })
      .strict(),
  }),
});

export function verifyInline(
  s: Stack,
  raw: unknown,
  annotation: string | undefined,
  current: boolean,
  namespace: string,
  workflow: string,
  intentHash: string,
) {
  const x = s.status.execution;
  requireThat(
    x?.integration &&
      x.workflowUID &&
      x.sequence &&
      Number.isSafeInteger(x.sequence) &&
      x.integration.namespace === namespace &&
      (!x.integration.engine || x.integration.engine === 'argo') &&
      annotation &&
      Buffer.byteLength(annotation) <= 16384,
  );
  const { spec } = inline.parse(raw);
  const hint = snapshot.parse(JSON.parse(annotation));
  // A retained revision may differ from the current one. Never use its hint
  // to replace missing current identity or to select an execution namespace.
  const binding = current ? snapshot.parse(x.integration) : hint;
  const param = spec.arguments.parameters[0];
  const intent = nativeIntent.parse(JSON.parse(param.value).intent);
  const refs = Object.entries(intent.inputRefs ?? {});
  requireThat(
    refs.length === Object.keys(intent.inputRefProvenance ?? {}).length &&
      refs.every(([key, ref]) => {
        const snapshot = intent.inputRefProvenance?.[key];
        return (
          Object.hasOwn(intent.inputs, key) &&
          ref.stack !== intent.stack &&
          snapshot?.stack === ref.stack &&
          snapshot.output === ref.output
        );
      }),
  );
  const sequence = Number(workflow.slice(workflow.lastIndexOf('-') + 1));
  const suffix = '-' + intentHash.slice(0, 16) + '-' + sequence;
  const prefix = intent.stack
    .replaceAll('.', '-')
    .slice(0, 63 - suffix.length)
    .replace(/-+$/, '');
  requireThat(
    isDeepStrictEqual(binding, hint) &&
      binding.namespace === namespace &&
      binding.registration.stackNamespace === s.metadata.namespace &&
      binding.serviceAccountName === spec.serviceAccountName &&
      param.name === binding.intent &&
      binding.templateRef === intent.workflowRef.name &&
      wireDigest(intent) === intentHash &&
      Number.isSafeInteger(sequence) &&
      sequence > 0 &&
      workflow === prefix + suffix &&
      (current ? sequence === x.sequence : sequence < x.sequence),
  );
  requireThat(
    object(raw) &&
      object(raw.spec) &&
      inlineDigest(raw.spec, binding.intent) === binding.registration.digest,
  );
  return binding.templateRef;
}
