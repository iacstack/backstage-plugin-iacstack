import { z } from 'zod';
import { canonical, inputValue, InputValue, publicKey } from './native';
import { RE2JS } from 're2js';
import { parseDocument } from 'yaml';
import { createHash } from 'node:crypto';
import { label, digest, requireThat } from './contract';

export const slug = label.max(26);
export const version = z.string().regex(/^v[1-9][0-9]{0,5}$/);
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const description = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const title = description.max(64);
export const identity = z
  .object({ kind: z.enum(['Offering', 'GoldenPath']), id: slug, version })
  .strict();
export type Identity = z.infer<typeof identity>;
export const ref = identity.extend({ digest }).strict();
export type Reference = z.infer<typeof ref>;
export const keyOf = (p: Identity) => p.kind + '/' + p.id + '/' + p.version;
export const pathFor = (p: Identity) =>
  (p.kind === 'Offering' ? 'offerings/' : 'blueprints/') + p.id + '/' + p.version + '.yaml';
export const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
export const binding = z
  .object({
    repository: z
      .string()
      .max(240)
      .regex(/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/),
    path: z
      .string()
      .max(160)
      .regex(/^modules\/[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/),
    revision: sha,
    engine: slug.optional(),
    workflow: label,
    release: z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/)
      .refine((s) => !/^latest$/i.test(s))
      .optional(),
  })
  .strict();
const nativeBinding = binding
  .extend({
    path: z
      .string()
      .max(160)
      .regex(/^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/),
    release: binding.shape.release.unwrap(),
    engine: z.enum(['argo', 'tekton']),
  })
  .strict();
const meta = {
  title,
  description: description.optional(),
  category: slug.optional(),
  technology: slug.optional(),
  domain: slug.optional(),
  owner: slug.optional(),
  tags: z.array(slug).max(10).optional(),
};
const pin = ref
  .extend({
    ...meta,
    commit: sha,
    deprecated: z.boolean().optional(),
    requires: z
      .array(ref.extend({ kind: z.literal('Offering') }).strict())
      .max(12)
      .optional(),
  })
  .strict();
export type Pin = z.infer<typeof pin>;
const unique = (xs: unknown[]) => new Set(xs).size === xs.length;
const reserved = new Set([
  'identity',
  'destination',
  'workflow',
  'workflow_ref',
  'source',
  'source_ref',
  'repository',
  'command',
  'script',
  'shell',
  'backend',
  'state',
  'authorization',
  'policy',
  'approval',
  'destroy',
  'revision',
  'constructor',
  'prototype',
  'value_from',
]);
const name = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/)
  .refine((k) => !reserved.has(k));
const opaque = z.string().regex(/^[a-z0-9][a-z0-9-]{0,61}#[A-Za-z0-9_-]{1,32}$/);
export const registry = z
  .object({
    entries: z.array(pin).max(5000),
    bindings: z.array(z.union([binding, nativeBinding])).max(5000),
    secretRefs: z
      .array(
        z
          .object({
            offering: slug,
            version,
            workflow: label,
            field: name.refine((k) => k.endsWith('_ref')),
            references: z.array(opaque).min(1).max(32).refine(unique),
          })
          .strict(),
      )
      .max(2048)
      .default([]),
  })
  .strict()
  .refine(
    (r) =>
      unique(r.entries.map(keyOf)) &&
      unique(r.bindings.map((b) => JSON.stringify(b))) &&
      unique(r.secretRefs.map((p) => [p.offering, p.version, p.workflow, p.field].join('/'))),
  );
export const entitlement = z
  .string()
  .regex(/^(Offering|GoldenPath)\/[a-z0-9][a-z0-9-]{0,25}\/v[1-9][0-9]{0,5}$/);

function check(value: unknown): asserts value {
  requireThat(value, 400, 'InvalidDefinition');
}
export const literal = z.union([
  z.boolean(),
  z.number().int().safe(),
  z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_./:@# -]*$/)
    .refine(
      (s) =>
        !s.includes('..') &&
        !s.includes('://') &&
        !/^(?:AKIA|ASIA|gh[pousr]_|glpat-|Bearer |-----BEGIN)/i.test(s),
    ),
]);
export type Literal = InputValue;
function safeCollection(v: InputValue): boolean {
  if (Array.isArray(v)) return v.every(safeCollection);
  if (typeof v === 'object')
    return Object.entries(v).every(
      ([k, x]) =>
        name.safeParse(k).success &&
        !/passw|credential|secret|token|private_?key|access_?key|api_?key|auth|pem|certificate|_ref$/.test(
          k,
        ) &&
        safeCollection(x),
    );
  return literal.safeParse(v).success;
}
const collection = inputValue.refine((v) => typeof v === 'object' && safeCollection(v));
const collectionProp = z
  .object({
    type: z.enum(['array', 'object']),
    default: z.never().optional(),
    title: title.optional(),
    description: description.optional(),
    enum: z
      .array(collection)
      .min(1)
      .max(32)
      .refine((xs) => unique(xs.map(canonical)))
      .optional(),
  })
  .strict();

export const inputKey = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,25}\.[a-z][a-z0-9_]{0,31}$/);
export const values = z
  .record(inputKey, z.union([literal, collection]))
  .refine((m) => Object.keys(m).length <= 256);
const prop = z
  .object({
    type: z.enum(['string', 'integer', 'boolean']),
    title: title.optional(),
    description: description.optional(),
    enum: z.array(literal).min(1).max(32).refine(unique).optional(),
    default: literal.optional(),
    pattern: z.string().min(2).max(96).optional(),
    minimum: z.number().int().safe().optional(),
    maximum: z.number().int().safe().optional(),
  })
  .strict();
export type Property =
  | z.infer<typeof prop>
  | (z.infer<typeof collectionProp> & {
      default?: never;
      pattern?: never;
      minimum?: never;
      maximum?: never;
    });

function validPattern(rule: string, value?: string) {
  if (!rule.startsWith('^') || !rule.endsWith('$') || /[{}()|]|\\[1-9]|\[\[:/.test(rule))
    return false;
  try {
    const regex = RE2JS.compile(rule);
    return value === undefined || regex.matches(value);
  } catch {
    return false;
  }
}
export function fits(p: Property, v: Literal) {
  if (p.type === 'array' || p.type === 'object')
    return (
      typeof v === 'object' &&
      Array.isArray(v) === (p.type === 'array') &&
      !!p.enum?.some((x) => canonical(x) === canonical(v))
    );
  if (typeof v === 'object' || (p.enum && !p.enum.some((x) => x === v))) return false;
  if (p.type === 'boolean') return typeof v === 'boolean';
  if (p.type === 'integer')
    return (
      typeof v === 'number' &&
      Number.isSafeInteger(v) &&
      v >= (p.minimum ?? Number.MIN_SAFE_INTEGER) &&
      v <= (p.maximum ?? Number.MAX_SAFE_INTEGER)
    );
  return typeof v === 'string' && (!p.pattern || validPattern(p.pattern, v));
}
export const schema = z
  .object({
    type: z.literal('object'),
    properties: z.record(name, prop),
    required: z.array(name).max(32).refine(unique),
    additionalProperties: z.literal(false),
    title: title.optional(),
    description: description.optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const fail = () => ctx.addIssue({ code: 'custom', message: 'Unsupported parameter schema' });
    if (
      Object.keys(s.properties).length > 32 ||
      !s.required.every((k) => Object.hasOwn(s.properties, k))
    )
      fail();
    for (const [k, p] of Object.entries(s.properties)) {
      if (p.pattern !== undefined && (p.type !== 'string' || !validPattern(p.pattern))) fail();
      if (
        (p.minimum !== undefined || p.maximum !== undefined) &&
        (p.type !== 'integer' || (p.minimum ?? -Infinity) > (p.maximum ?? Infinity))
      )
        fail();
      if (p.enum?.some((v) => !fits(p, v)) || (p.default !== undefined && !fits(p, p.default)))
        fail();
      if (k.endsWith('_ref')) {
        if (p.type !== 'string' || !p.enum?.every((v) => opaque.safeParse(v).success)) fail();
      } else if (
        /passw|credential|secret|token|private_?key|access_?key|api_?key|auth|pem|certificate/.test(
          k,
        )
      )
        fail();
    }
  });
const nativeSchema = z
  .object({
    type: z.literal('object'),
    properties: z.record(name, z.union([prop, collectionProp])),
    required: z.array(name).max(32).refine(unique),
    additionalProperties: z.literal(false),
    title: title.optional(),
    description: description.optional(),
  })
  .strict()
  .refine((s) => {
    const properties = Object.fromEntries(
      Object.entries(s.properties).map(([k, p]) => [
        k,
        p.type === 'object' || p.type === 'array' ? { type: 'boolean' } : p,
      ]),
    );
    return (
      schema.safeParse({ ...s, properties }).success &&
      Object.values(s.properties).every((p) => p.enum?.every((v) => fits(p, v)) ?? true)
    );
  });
export type Schema = z.infer<typeof schema> | z.infer<typeof nativeSchema>;
export const contextKey = name.refine(
  (k) => !/(?:password|secret|credential|token|auth|private_key|_ref$)/.test(k),
);
const pattern = z
  .string()
  .min(1)
  .max(128)
  .regex(/^(?:[a-z0-9-]|\{(?:instance|id|node|context\.[a-z][a-z0-9_]{0,31})\})+$/);
const displayPattern = z
  .string()
  .min(1)
  .max(128)
  .regex(/^(?:[A-Za-z0-9_. -]|\{(?:instance|id|node|context\.[a-z][a-z0-9_]{0,31})\})+$/);
const base = {
  ...meta,
  namePattern: pattern.optional(),
  displayPattern: displayPattern.optional(),
  id: slug,
  version,
  apiVersion: z.literal('portal.iacstack.io/v1alpha2'),
};
const legacyOffering = z
  .object({
    ...base,
    kind: z.literal('Offering'),
    source: binding,
    schema,
    contexts: z.record(name, contextKey).optional(),
  })
  .strict();
const operational = z.union([
  z.object({ mode: z.literal('OnDemand') }).strict(),
  z.object({ mode: z.literal('Continuous') }).strict(),
  z
    .object({
      mode: z.literal('Continuous'),
      driftCheckMode: z.enum(['ReadOnly', 'Reconcile']),
      driftCheckInterval: z.string().regex(/^[1-9][0-9]{0,4}[smh]$/),
    })
    .strict(),
]);
// No enum on a collection means it can only be supplied by a typed output.
export const outputOnly = (p: Property) => (p.type === 'array' || p.type === 'object') && !p.enum;
const publicName = name.refine(publicKey);
const outputs = z
  .record(
    publicName,
    z
      .object({
        type: z.enum(['string', 'integer', 'boolean', 'object', 'array']),
        description: description.optional(),
      })
      .strict(),
  )
  .refine((m) => Object.keys(m).length > 0 && Object.keys(m).length <= 32);
const nativeOffering = legacyOffering
  .extend({
    apiVersion: z.literal('portal.iacstack.io/v1alpha3'),
    source: nativeBinding,
    schema: nativeSchema,
    outputs: outputs.optional(),
    executionData: z
      .array(
        z
          .string()
          .regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/)
          .refine(publicKey),
      )
      .min(1)
      .max(32)
      .refine(unique)
      .optional(),
    wireProfile: z.literal('native-json-v1'),
    allowedOverrides: z
      .record(name, z.object({ enum: z.array(inputValue).min(1).max(16) }).strict())
      .optional(),
    reconciliation: operational,
    lifecycle: z.object({ deletionPolicy: z.literal('Retain') }).strict(),
  })
  .strict();
export const offering = z.union([legacyOffering, nativeOffering]);
export type Offering = z.infer<typeof offering>;
const parameter = z.union([
  z.object({ fixed: literal }).strict(),
  z.object({ expose: z.literal(true) }).strict(),
  z.object({ shared: name }).strict(),
  z.object({ context: contextKey }).strict(),
  z.object({ useDefault: z.literal(true) }).strict(),
]);
const nativeParameter = z.union([
  parameter,
  z.object({ fixed: collection }).strict(),
  z.object({ output: z.object({ stack: slug, name: publicName }).strict() }).strict(),
]);
const node = z
  .object({
    name: slug,
    offering: ref.extend({ kind: z.literal('Offering') }).strict(),
    dependsOn: z.array(slug).max(11).refine(unique),
    parameters: z.record(name, parameter),
  })
  .strict();
export const blueprintV2 = z
  .object({
    ...base,
    kind: z.literal('GoldenPath'),
    shared: schema,
    stacks: z.array(node).min(1).max(12),
  })
  .strict();
export type Blueprint = z.infer<typeof blueprintV2> | z.infer<typeof blueprintV3>;
const blueprintV3 = blueprintV2
  .extend({
    apiVersion: z.literal('portal.iacstack.io/v1alpha3'),
    stacks: z
      .array(node.extend({ parameters: z.record(name, nativeParameter) }).strict())
      .min(1)
      .max(12),
  })
  .strict();
export const definition = z.union([
  z.discriminatedUnion('kind', [legacyOffering, blueprintV2]),
  z.discriminatedUnion('kind', [nativeOffering, blueprintV3]),
]);
export type Definition = z.infer<typeof definition>;
export function checkKeys(value: unknown, depth = 0) {
  check(depth <= 18);
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      check(k !== '__proto__' && k !== 'constructor' && k !== 'prototype');
      checkKeys(v, depth + 1);
    }
  }
}
// JSON.parse discards duplicate keys. Check a bounded syntax tree before accepting the result.
export function checkedJson(raw: string) {
  check(Buffer.byteLength(raw) <= 65536);
  const data = JSON.parse(raw);
  checkKeys(data);
  const parsed = parseDocument(raw, {
    schema: 'json',
    uniqueKeys: true,
    merge: false,
    resolveKnownTags: false,
    strict: true,
  });
  check(!parsed.errors.length && !parsed.warnings.length);
  return data;
}
export function checkedYaml(raw: string) {
  check(Buffer.byteLength(raw) <= 32768);
  const doc = parseDocument(raw, {
    schema: 'core',
    uniqueKeys: true,
    merge: false,
    customTags: [],
    resolveKnownTags: false,
    strict: true,
  });
  check(!doc.errors.length && !doc.warnings.length);
  const js = doc.toJS({ maxAliasCount: 0 });
  checkKeys(js);
  return definition.parse(js);
}
export function checkBinding(source: Offering, policy: z.infer<typeof registry>) {
  for (const key of Object.keys(source.contexts ?? {}))
    check(Object.hasOwn(source.schema.properties, key) && !key.endsWith('_ref'));
  check(policy.bindings.some((v) => JSON.stringify(v) === JSON.stringify(source.source)));
  for (const [key, p] of Object.entries(source.schema.properties)) {
    if (key.endsWith('_ref'))
      check(
        p.enum?.every(
          (v) =>
            typeof v === 'string' &&
            policy.secretRefs
              .find(
                (p) =>
                  p.offering === source.id &&
                  p.version === source.version &&
                  p.workflow === source.source.workflow &&
                  p.field === key,
              )
              ?.references.includes(v),
        ),
      );
  }
}
function compatible(a: Property, b: Property) {
  if (a.type !== b.type) return false;
  if (a.enum) return a.enum.every((v) => fits(b, v));
  return (
    !b.enum &&
    (!b.pattern || a.pattern === b.pattern) &&
    (a.minimum ?? -Infinity) >= (b.minimum ?? -Infinity) &&
    (a.maximum ?? Infinity) <= (b.maximum ?? Infinity)
  );
}
export function validateGraph(bp: Blueprint, modules: Map<string, Offering>) {
  const pending = new Map(bp.stacks.map((n) => [n.name, n]));
  check(pending.size === bp.stacks.length);
  const earlier = new Map<string, Offering>();
  const used = new Set<string>();
  for (const n of bp.stacks) {
    check(n.name !== 'shared');
    check(n.dependsOn.every((k) => pending.has(k)));
    const o = modules.get(keyOf(n.offering));
    check(o);
    if ('wireProfile' in o) check(bp.apiVersion === 'portal.iacstack.io/v1alpha3');
    for (const dep of n.dependsOn) {
      const node = pending.get(dep);
      check(node);
      const upstream = modules.get(keyOf(node.offering));
      check(
        upstream && (!('wireProfile' in upstream) || upstream.reconciliation.mode !== 'OnDemand'),
      );
    }
    const fields = o.schema.properties;
    check(Object.keys(n.parameters).length === Object.keys(fields).length);
    for (const [k, p] of Object.entries(fields)) {
      const b = n.parameters[k];
      check(b && Object.hasOwn(n.parameters, k));
      const bound = o.contexts?.[k];
      if (bound) check('context' in b && b.context === bound);
      if (outputOnly(p)) check('output' in b || 'useDefault' in b);
      if ('output' in b) {
        const { stack, name: output } = b.output;
        const producer = earlier.get(stack);
        check('wireProfile' in o && producer && 'wireProfile' in producer);
        check(n.dependsOn.includes(stack) && producer.outputs?.[output]?.type === p.type);
        // Controller references carry values, not constraints or override grants.
        check(
          publicName.safeParse(k).success &&
            !o.allowedOverrides?.[k] &&
            !p.enum &&
            !('pattern' in p) &&
            !('minimum' in p) &&
            !('maximum' in p),
        );
      }
      if ('context' in b) check(!k.endsWith('_ref'));
      if ('fixed' in b) check(fits(p, b.fixed));
      if ('useDefault' in b) check(p.default !== undefined || !o.schema.required.includes(k));
      if ('shared' in b) {
        const from = bp.shared.properties[b.shared];
        check(from && compatible(from, p) && !k.endsWith('_ref') && !b.shared.endsWith('_ref'));
        check(
          !o.schema.required.includes(k) ||
            bp.shared.required.includes(b.shared) ||
            from.default !== undefined,
        );
        used.add(b.shared);
      }
    }
    earlier.set(n.name, o);
  }
  check(Object.keys(bp.shared.properties).every((k) => used.has(k)));
  while (pending.size) {
    const next = [...pending.values()].find((n) => n.dependsOn.every((d) => !pending.has(d)));
    check(next);
    pending.delete(next.name);
  }
}
export function resolveValues(
  s: Schema,
  provided: Record<string, Literal>,
  prefix: string,
  used: Set<string>,
) {
  const result: Record<string, Literal> = {};
  for (const [k, p] of Object.entries(s.properties)) {
    const key = prefix + '.' + k;
    const v = provided[key] ?? p.default;
    used.add(key);
    if (v === undefined) {
      check(!s.required.includes(k));
      continue;
    }
    check(fits(p, v));
    result[k] = v;
  }
  return result;
}
