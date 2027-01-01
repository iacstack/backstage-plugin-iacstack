import { z } from 'zod';
import { parseDocument, stringify } from 'yaml';
import type { Scope } from './access';
import { apiVersion, label, requireThat, hash } from './contract';

const short = label.refine((v) => v.length <= 26);
const version = z.string().regex(/^v[1-9][0-9]{0,5}$/);
const kind = z.enum(['network', 'ec2', 'database', 'ansible']);
const key = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/)
  .refine(
    (k) =>
      ![
        'constructor',
        'prototype',
        'service',
        'owner',
        'environment',
        'namespace',
        'workflow',
        'source',
        'backend',
        'state',
        'command',
        'script',
        'shell',
        'approval',
        'authorization',
        'destroy',
        'policy',
        'revision',
      ].includes(k),
  );
const field = z
  .object({
    key,
    type: z.enum(['choice', 'integer', 'boolean', 'secretRef']),
    choices: z
      .array(z.union([z.string().max(96), z.number().int().min(0).max(65535), z.boolean()]))
      .min(1)
      .max(16),
  })
  .strict()
  .refine((f) => {
    if (new Set(f.choices).size !== f.choices.length) return false;
    if (f.type === 'secretRef')
      return (
        f.key.endsWith('_ref') &&
        f.choices.every(
          (v) =>
            typeof v === 'string' &&
            /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?#[a-zA-Z0-9_-]{1,32}$/.test(v),
        )
      );
    if (/password|credential|secret|token|private_key|access_key|api_key|_ref$/.test(f.key))
      return false;
    return f.choices.every((v) =>
      f.type === 'choice'
        ? typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(v)
        : typeof v === (f.type === 'integer' ? 'number' : 'boolean'),
    );
  });
const unique = (v: string[]) => new Set(v).size === v.length;
const template = z
  .object({ type: kind, fields: z.array(field).max(8) })
  .strict()
  .refine((t) => unique(t.fields.map((f) => f.key)));
const ref = { name: short, version };
export const goldenCatalog = z
  .object({
    types: z.array(template).min(1).max(4),
    published: z
      .array(z.object({ ...ref, commit: z.string().regex(/^[0-9a-f]{40}$/) }).strict())
      .max(32)
      .default([]),
  })
  .strict()
  .refine(
    (g) =>
      unique(g.types.map((t) => t.type)) &&
      unique(g.published.map((p) => p.name + '/' + p.version)),
  );
const scalar = z.union([z.string().max(96), z.number().int().safe(), z.boolean()]);
const parameter = z.union([
  z.object({ fixed: scalar }).strict(),
  z.object({ expose: z.literal(true) }).strict(),
]);
const node = z
  .object({
    name: short,
    type: kind,
    dependsOn: z.array(short).max(11),
    parameters: z.record(key, parameter),
  })
  .strict();
export const blueprint = z
  .object({
    apiVersion: z.literal('portal.iacstack.io/v1alpha1'),
    kind: z.literal('GoldenPath'),
    ...ref,
    stacks: z.array(node).min(1).max(12),
  })
  .strict();
export type Blueprint = z.infer<typeof blueprint>;
const destination = { cluster: label, namespace: label };
export const goldenInput = z.discriminatedUnion('mode', [
  z.object({ ...destination, mode: z.literal('design'), definition: blueprint }).strict(),
  z
    .object({
      ...destination,
      mode: z.literal('consume'),
      ...ref,
      service: short,
      values: z.record(z.string().regex(/^[a-z0-9-]{1,26}\.[a-z][a-z0-9_]{0,31}$/), scalar),
    })
    .strict(),
]);
export type GoldenInput = z.infer<typeof goldenInput>;
export const goldenRef = z.object(ref).strict();
export function pathOf(r: { name: string; version: string }) {
  return 'blueprints/' + r.name + '/' + r.version + '.yaml';
}
function check(ok: unknown): asserts ok {
  requireThat(ok, 400, 'InvalidBlueprint');
}
export function parseBlueprint(text: string) {
  check(Buffer.byteLength(text) <= 32768);
  const doc = parseDocument(text, {
    schema: 'core',
    uniqueKeys: true,
    merge: false,
    customTags: [],
    resolveKnownTags: false,
    strict: true,
  });
  check(!doc.errors.length && !doc.warnings.length);
  return blueprint.parse(doc.toJS({ maxAliasCount: 0 }));
}
export function inspectBlueprint(s: Scope, b: Blueprint) {
  const config = s.catalog?.golden;
  check(config && unique(b.stacks.map((n) => n.name)));
  const remaining = new Map(b.stacks.map((n) => [n.name, n]));
  const emitted = new Set<string>();
  const fields = [];
  for (const n of b.stacks) {
    const type = config.types.find((t) => t.type === n.type);
    check(type && unique(n.dependsOn) && n.dependsOn.every((dep) => remaining.has(dep)));
    check(type.fields.length === Object.keys(n.parameters).length);
    for (const f of type.fields) {
      check(Object.hasOwn(n.parameters, f.key));
      const p = n.parameters[f.key];
      if ('fixed' in p) check(f.choices.includes(p.fixed));
      else fields.push({ ...f, key: n.name + '.' + f.key });
    }
  }
  while (remaining.size) {
    const ready = [...remaining.values()].filter((n) => n.dependsOn.every((d) => emitted.has(d)));
    check(ready.length > 0);
    for (const n of ready) {
      emitted.add(n.name);
      remaining.delete(n.name);
    }
  }
  return {
    fields,
    stacks: b.stacks.map(({ name, type, dependsOn }) => ({ name, type, dependsOn })),
  };
}
export function renderGolden(
  s: Scope,
  b: Blueprint,
  order: Extract<GoldenInput, { mode: 'consume' }>,
) {
  const { fields } = inspectBlueprint(s, b);
  const g = s.catalog;
  check(g && g.revision && g.aliases && order.name === b.name && order.version === b.version);
  const aliases = g.aliases;
  check(
    Object.keys(order.values).length === fields.length &&
      fields.every(
        (f) => Object.hasOwn(order.values, f.key) && f.choices.includes(order.values[f.key]),
      ),
  );
  const stackName = (n: string) => label.parse(order.service + '-' + n);
  return b.stacks.map((n) => {
    const name = stackName(n.name);
    const inputs = Object.fromEntries(
      Object.entries(n.parameters).map(([k, p]) => [
        k,
        String('fixed' in p ? p.fixed : order.values[n.name + '.' + k]),
      ]),
    );
    const manifest = {
      apiVersion,
      kind: 'IaCStack',
      metadata: {
        name,
        namespace: s.namespace,
        labels: {
          'iacstack.io/service': order.service,
          'iacstack.io/team': s.team,
          'iacstack.io/environment': s.environment,
          'iacstack.io/golden-path': b.name,
          'iacstack.io/golden-version': b.version,
        },
      },
      spec: {
        sourceRef: { repository: g.module, path: 'modules/' + n.type, version: g.revision },
        workflowRef: { name: aliases[n.type] },
        lifecycle: { deletionPolicy: 'Retain' },
        inputs: { service: order.service, owner: s.team, environment: s.environment, ...inputs },
        ...(n.dependsOn.length
          ? { dependsOn: n.dependsOn.map((d) => ({ name: stackName(d) })) }
          : {}),
      },
    };
    return {
      name,
      path: ['infra', s.cluster, s.namespace, name + '.yaml'].join('/'),
      content: stringify(manifest, { lineWidth: 0 }),
    };
  });
}
export function proposal(s: Scope, input: GoldenInput, published?: Blueprint) {
  const g = s.catalog;
  check(g?.golden && s.cluster === input.cluster && s.namespace === input.namespace);
  const b = input.mode === 'design' ? input.definition : published;
  check(b);
  const view = inspectBlueprint(s, b);
  const files =
    input.mode === 'design'
      ? [{ name: b.name, path: pathOf(b), content: stringify(b, { lineWidth: 0 }) }]
      : renderGolden(s, b, input);
  const destination =
    (g.host ?? 'github.com') + '/' + g.owner + '/' + g.repository + '@' + g.branch;
  return {
    files,
    destination,
    stacks: view.stacks,
    stamp: hash([
      g.provider ?? 'github',
      ...(g?.publishing ? [g.publishing] : []),
      g.module,
      destination,
      s.cluster,
      s.namespace,
      s.team,
      g.revision,
      g.aliases,
      g.golden.types,
      input.mode === 'consume'
        ? g.golden.published.find((p) => p.name === b.name && p.version === b.version)?.commit
        : null,
      files,
    ]),
  };
}
