import { ordinaryAdmission } from './ordinaryProfile';
import { z } from 'zod';
import { digest, dns, hash, label, requireThat } from './contract';
import { key, reviewId, taskId, sha } from './publishing';

// Only data selectors. No expression evaluator or caller-supplied action identifiers.
const field = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s) && s !== 'prototype');
const pointer = z
  .string()
  .max(256)
  .refine(
    (s) =>
      s.startsWith('/') &&
      s.split('/').length <= 7 &&
      s
        .slice(1)
        .split('/')
        .every((k) => field.safeParse(k).success),
  );
const mappedFiles = z.strictObject({
  from: z.literal('preview.files'),
  fields: z
    .record(field, z.enum(['path', 'contentUtf8']))
    .refine((m) => Object.keys(m).length === 2 && new Set(Object.values(m)).size === 2),
});
const parameters = z
  .record(
    field.refine(
      (k) =>
        !['action', 'actionid', 'templateref', 'secrets', 'token', 'credentials'].includes(
          k.toLowerCase(),
        ),
    ),
    z.union([
      z.enum([
        'destination.fullName',
        'destination.branch',
        'destination.host',
        'request.id',
        'intent.name',
      ]),
      mappedFiles,
    ]),
  )
  .refine((m) => {
    const values = Object.values(m);
    return (
      values.length <= 12 &&
      values.includes('request.id') &&
      values.filter((v) => typeof v === 'object').length === 1
    );
  });
const result = z
  .strictObject({
    kind: z.enum(['PR', 'MR']),
    created: z.strictObject({
      pointer,
      equals: z.union([z.literal(true), z.enum(['PR_CREATED', 'MR_CREATED', 'created'])]),
    }),
    number: pointer.optional(),
    url: pointer.optional(),
  })
  .refine(
    (r) =>
      (typeof r.created.equals !== 'string' ||
        !r.created.equals.endsWith('_CREATED') ||
        r.created.equals.startsWith(r.kind + '_')) &&
      [r.number, r.url].every((p) => !p || p !== r.created.pointer),
  );
const reviewLink = z.strictObject({
  path: z
    .string()
    .max(400)
    .regex(/^\/(?:[a-zA-Z0-9_-]+\/){3,10}\{number\}$/),
});
const templateRef = z.string().regex(/^template:[a-z0-9-]{1,63}\/[a-z0-9-]{1,63}$/);
export const flowPublishing = z.strictObject({
  contract: z.literal('scaffolder-flow/v1'),
  templateRef,
  templateDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  bindingRevision: key,
  parameters,
  result,
  reviewLink: reviewLink.optional(),
});
const coordinates = z.strictObject({
  host: dns.refine((h) => h.includes('.') && new URL('https://' + h).hostname === h),
  owner: label,
  repository: label,
  branch: label,
});
export const flowTarget = coordinates
  .extend({ publishing: flowPublishing })
  .refine(
    (t) =>
      !t.publishing.reviewLink ||
      t.publishing.reviewLink.path.startsWith('/' + t.owner + '/' + t.repository + '/'),
  );
export type FlowTarget = z.infer<typeof flowTarget>;

// Host-owned admission attestation, separate from catalog data. An ordinary
// Scaffolder installation by itself does not provide these guarantees.
export const flowPolicy = z.strictObject({
  catalog: key,
  destination: key,
  bindingRevision: key,
  templateRef,
  templateDigest: flowPublishing.shape.templateDigest,
  target: z.string().max(512),
  expires: z.iso.datetime(),
  immutableExecution: z.literal(true),
  targetConfined: z.literal(true),
  delegatedOnly: z.literal(true),
  authorizationAtWrite: z.literal(true),
  replayProtected: z.literal(true),
});
export type FlowPolicy = z.infer<typeof flowPolicy>;
export function address(t: FlowTarget) {
  return t.host + '/' + t.owner + '/' + t.repository + '@' + t.branch;
}
export function authorizeFlow(
  policies: FlowPolicy[] | undefined,
  catalog: string,
  destination: string,
  t: FlowTarget,
) {
  const matches = policies?.filter((p) => p.catalog === catalog && p.destination === destination);
  const b = t.publishing;
  requireThat(
    matches?.length === 1 &&
      matches[0].templateRef === b.templateRef &&
      matches[0].bindingRevision === b.bindingRevision &&
      matches[0].templateDigest === b.templateDigest &&
      matches[0].target === address(t) &&
      Date.parse(matches[0].expires) > Date.now(),
    403,
    'Forbidden',
  );
  return matches[0];
}
export type FlowClient = {
  entity: (ref: string) => Promise<unknown>;
  dispatch: (input: { templateRef: string; values: Record<string, unknown> }) => Promise<unknown>;
  read: (id: string, events?: boolean) => Promise<unknown>;
};

// Compare JSON independently of object member order. Preserve array order and primitive types.
export function fingerprint(value: unknown): string {
  return hash(
    JSON.parse(
      JSON.stringify(value, (_key, v) =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      ),
    ),
  );
}
export async function executable(client: FlowClient, t: FlowTarget) {
  const b = t.publishing;
  const [ns, name] = b.templateRef.slice(9).split('/');
  const entity = z
    .object({
      kind: z.literal('Template'),
      apiVersion: z.literal('scaffolder.backstage.io/v1beta3'),
      metadata: z.object({ name: z.literal(name), namespace: z.literal(ns).default('default') }),
      spec: z
        .object({
          steps: z
            .array(
              z
                .object({
                  action: z
                    .string()
                    .regex(/^[a-zA-Z0-9:_./-]+$/)
                    .max(160),
                  id: z.string().optional(),
                  name: z.string().optional(),
                })
                .passthrough(),
            )
            .min(1)
            .max(100),
          output: z.record(z.string(), z.unknown()).optional(),
          EXPERIMENTAL_recovery: z.never().optional(),
        })
        .passthrough(),
    })
    .parse(await client.entity(b.templateRef));
  requireThat('sha256:' + fingerprint(entity.spec) === b.templateDigest);
  const steps = entity.spec.steps.map((s, i) => ({
    ...s,
    id: s.id ?? 'step-' + (i + 1),
    name: s.name ?? s.action,
  }));
  return fingerprint({ apiVersion: entity.apiVersion, steps, output: entity.spec.output ?? {} });
}
export function mappedValues(
  t: FlowTarget,
  id: string,
  service: string,
  files: { path: string; content: string; name: string }[],
  scope: { root?: string; cluster?: string; namespace?: string },
) {
  const available = {
    'destination.fullName': t.owner + '/' + t.repository,
    'destination.branch': t.branch,
    'destination.host': t.host,
    'request.id': id,
    'intent.name': service,
  };
  requireThat(
    files.length && files.length <= 12 && new Set(files.map((f) => f.path)).size === files.length,
  );
  for (const f of files)
    requireThat(
      f.path ===
        [scope.root, scope.cluster, scope.namespace, label.parse(f.name) + '.yaml'].join('/') &&
        Buffer.byteLength(f.content) <= 35000 &&
        Buffer.from(f.content).toString('utf8') === f.content,
    );
  const values = Object.fromEntries(
    Object.entries(t.publishing.parameters).map(([k, v]) => [
      k,
      typeof v === 'string'
        ? available[v]
        : files.map((f) =>
            Object.fromEntries(
              Object.entries(v.fields).map(([k, field]) => [
                k,
                field === 'path' ? f.path : f.content,
              ]),
            ),
          ),
    ]),
  );
  const data = JSON.stringify(values);
  requireThat(Buffer.byteLength(data) <= 196608, 413, 'TooLarge');
  requireThat(!data.includes('$' + '{{') && !data.includes('{%'), 400, 'InvalidInput');
  return values;
}

// Retain a minimal historical result decoder and hashes. No template source, files, logs or secrets.
export const flowRecord = coordinates.extend({
  contract: z.literal('scaffolder-flow/v1'),
  templateRef,
  templateDigest: flowPublishing.shape.templateDigest,
  bindingRevision: key,
  observation: digest.optional(),
  executable: digest,
  parameters: digest,
  result,
  reviewLink: reviewLink.optional(),
});
export type FlowRecord = z.infer<typeof flowRecord>;
export function flowBinding(t: FlowTarget, executable: string, values: Record<string, unknown>) {
  const { publishing, ...coords } = t;
  return flowRecord.parse({
    ...coords,
    ...publishing,
    executable,
    parameters: fingerprint(values),
  });
}
function select(data: unknown, path?: string) {
  if (!path) return;
  for (const key of path.slice(1).split('/')) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.hasOwn(data, key))
      return;
    data = (data as Record<string, unknown>)[key];
  }
  return data;
}
export function validatedLink(f: FlowRecord, raw: unknown, number: unknown) {
  if (!f.reviewLink || typeof raw !== 'string' || raw.length > 1024) return;
  const prefix = 'https://' + f.host + f.reviewLink.path.slice(0, -8);
  if (!raw.startsWith(prefix)) return;
  const n = Number(raw.slice(prefix.length));
  if (
    !reviewId.safeParse(n).success ||
    raw !== prefix + n ||
    (number !== undefined && number !== n)
  )
    return;
  return raw;
}
export const flowReceipt = z.strictObject({
  task: taskId,
  kind: result.shape.kind,
  at: z.iso.datetime(),
  number: reviewId.optional(),
  url: z.string().max(1024).optional(),
});
export type FlowReceipt = z.infer<typeof flowReceipt>;
export async function readCompletion(
  client: FlowClient,
  f: FlowRecord,
  task: string,
  actor: string,
) {
  const data = z
    .object({
      id: z.literal(taskId.parse(task)),
      status: z.string(),
      createdBy: z.literal(actor).optional(),
      isDryRun: z.literal(false).optional(),
      spec: z.object({
        apiVersion: z.string(),
        steps: z.array(z.unknown()),
        output: z.unknown(),
        parameters: z.unknown(),
        isDryRun: z.literal(false).optional(),
        EXPERIMENTAL_recovery: z.never().optional(),
        templateInfo: z.object({ entityRef: z.literal(f.templateRef) }),
        user: z.object({ ref: z.literal(actor) }),
      }),
    })
    .parse(await client.read(task));
  const { apiVersion, steps, output, parameters } = data.spec;
  requireThat(
    fingerprint({ apiVersion, steps, output }) === f.executable &&
      fingerprint(parameters) === f.parameters,
  );
  if (['processing', 'open'].includes(data.status)) return { status: 'queued' };
  if (['cancelled', 'failed'].includes(data.status)) return { status: 'flowFailed' };
  requireThat(data.status === 'completed');
  const events = z
    .array(z.object({ taskId: z.literal(task), type: z.string(), body: z.unknown() }))
    .max(1000)
    .parse(await client.read(task, true));
  const end = events.filter((e) => e.type === 'completion');
  requireThat(end.length === 1);
  const body = z
    .object({
      status: z.literal('completed').optional(),
      isDryRun: z.literal(false).optional(),
      error: z.never().optional(),
      output: z.unknown().optional(),
    })
    .parse(end[0].body);
  const r = f.result;
  if (select(body.output, r.created.pointer) !== r.created.equals)
    return { status: 'flowCompleted' };
  const number = select(body.output, r.number);
  const url = validatedLink(f, select(body.output, r.url), number);
  const receipt: FlowReceipt = {
    kind: r.kind,
    task,
    at: new Date().toISOString(),
    number: reviewId.safeParse(number).data,
    url,
  };
  return { status: r.kind === 'MR' ? 'mrCreated' : 'prCreated', receipt };
}

// Only host-imported facts. Never accept observations in browser payloads.
export const attribution = z.strictObject({
  request: z.uuid(),
  destination: key,
  stamp: digest,
  task: taskId.optional(),
  admissions: z
    .array(
      z.strictObject({
        cluster: label,
        namespace: label,
        kind: z.enum(['IaCStack', 'IaCStackComposition']),
        name: dns,
        digest,
        admittedSpec: digest,
        ordinary: ordinaryAdmission.optional(),
        uid: z.uuid(),
        generation: z.number().int().positive().safe(),
        sync: z.strictObject({ revision: sha, at: z.iso.datetime() }).optional(),
      }),
    )
    .max(12)
    .default([]),
  review: z
    .strictObject({
      number: reviewId,
      head: sha,
      at: z.iso.datetime(),
      approval: z.enum(['approved', 'rejected']).optional(),
      approvedHead: sha.optional(),
      base: sha.optional(),
      merge: z.strictObject({ head: sha, commit: sha, at: z.iso.datetime() }).optional(),
    })
    .optional(),
});
