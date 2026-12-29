// Offline harness for roadmap variants. Never imported by the distributed plugins.
import { z } from 'zod';
import { dns, inputRefs, outputNames } from '../../plugins/backend/src/contract';
import { inputMap } from '../../plugins/backend/src/native';
const ref = z.object({ name: dns }).strict();
const intent = z
  .object({
    sourceRef: z
      .object({
        repository: z.string().min(1),
        version: z.string().regex(/^[0-9a-f]{40}$/),
        path: z.string().max(512).optional(),
      })
      .strict(),
    workflowRef: ref.optional(),
    pipelineRef: ref.optional(),
    inputs: inputMap.optional(),
    outputs: outputNames.optional(),
    inputRefs: inputRefs.optional(),
  })
  .strict();
export function parseIntent(raw: unknown, allowRoot: boolean, allowAlias: boolean) {
  const { pipelineRef, workflowRef, sourceRef, ...rest } = intent.parse(raw);
  if (pipelineRef && (!allowAlias || workflowRef)) throw Error('Ambiguous or unsupported spelling');
  const path = sourceRef.path ?? '.';
  if (
    path === '.'
      ? !allowRoot
      : !/^([a-zA-Z0-9][a-zA-Z0-9_.-]*)(\/[a-zA-Z0-9][a-zA-Z0-9_.-]*)*$/.test(path)
  )
    throw Error('Invalid path');
  return { ...rest, sourceRef: { ...sourceRef, path }, workflowRef: workflowRef ?? pipelineRef };
}
type Resource = { kind: string; name: string; namespaced: boolean };
export function checkDiscovery(
  rows: { groupVersion: string; resources: Resource[] }[],
  expected: Resource[],
  versions: string[],
) {
  return (
    versions.length > 0 &&
    expected.length === 7 &&
    versions.every((v) => {
      const matches = rows.filter((row) => row.groupVersion === 'iacstack.io/' + v);
      return (
        matches.length === 1 &&
        expected.every(
          (e) =>
            matches[0].resources.filter(
              (r) => r.kind === e.kind && r.name === e.name && r.namespaced,
            ).length === 1,
        )
      );
    })
  );
}
export function chooseWorkflow(
  requested: string | undefined,
  namespace: string,
  profiles: { namespace: string; engine: string; names: string[] }[],
  aliases: Record<string, string>,
  global: boolean,
  fallback?: string,
) {
  const name = requested ?? fallback;
  if (!name || new Set(profiles.map((p) => p.namespace)).size !== profiles.length)
    throw Error('Missing or ambiguous');
  if (Object.hasOwn(aliases, name)) return aliases[name];
  const selected =
    profiles.find((p) => p.namespace === namespace) ??
    (global ? profiles.find((p) => p.namespace === '*') : undefined);
  if (!selected?.names.includes(name)) throw Error('Unavailable');
  return selected.engine;
}
