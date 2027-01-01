// RFC 013 at 81e31b0. The wire contract is separate from the lab-only runtime gate.
import { isDeepStrictEqual as equal } from 'node:util';
import { RE2JS } from 're2js';
import { z } from 'zod';
import { apiVersion, hash, id, label, requireThat, digest } from './contract';
import { permit, prefix, supported, valid } from './access';
import { canonical, inputMap, inputValue, publicKey, type InputValue } from './native';
import { checkKeys, checkedJson, sha256 } from './offering';
import { sha } from './publishing';
import type { Review } from './scm';
import { publishFiles } from './gitops';

const exactVersion = z
  .string()
  .max(64)
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const artifact = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const templateRef = z.object({ name: label, version: exactVersion, digest: artifact }).strict();
const configRevision = z.string().min(1).max(128);
const discovery = z.object({
  schema: z.literal('iacstack.io/capabilities/v1'),
  controllerVersion: z.enum(['v0.9.0', 'v0.9.1']),
  configRevision,
  readyUntil: z.iso.datetime(),
  composition: z.string(),
  catalog: z.string(),
  outputContracts: z.string(),
  history: z.literal('disabled'),
});
export function platformCapabilities(
  raw: unknown,
  expected: string,
  now = Date.now(),
  read091 = false,
) {
  const c = discovery.parse(raw);
  requireThat(c.controllerVersion === (read091 ? 'v0.9.1' : 'v0.9.0'));
  const remaining = Date.parse(c.readyUntil) - now;
  requireThat(c.configRevision === expected && remaining > 0 && remaining <= 180000);
  return {
    composition: c.composition === 'v1alpha1' && c.catalog === 'v1',
    catalog: c.catalog === 'v1',
    impact: c.outputContracts === 'v2',
    attempts: false,
  };
}

// The installation and audience names come only from the protected profile.
// An unavailable projection never results in LIST, a different audience or Git.
export async function platformDiscovery(
  trusted: {
    namespace: string;
    audience: string;
    configRevision: string;
    pins: Pin[];
    capabilitiesUID?: string;
    read091?: boolean;
  },
  reader: {
    allowed: (namespace: string, name: string) => Promise<boolean>;
    get: (path: string) => Promise<unknown>;
  },
  now = Date.now(),
) {
  const ns = label.parse(trusted.namespace);
  async function config(name: string, key: string) {
    permit(await reader.allowed(ns, name));
    const cm = z
      .object({
        apiVersion: z.literal('v1'),
        kind: z.literal('ConfigMap'),
        metadata: z.object({
          name: z.literal(name),
          uid:
            name === 'iacstack-capabilities' && trusted.capabilitiesUID
              ? z.literal(trusted.capabilitiesUID)
              : z.string().optional(),
          namespace: z.literal(ns),
          deletionTimestamp: z.never().optional(),
        }),
        data: z.record(z.string(), z.string()),
      })
      .parse(await reader.get('/api/v1/namespaces/' + ns + '/configmaps/' + name));
    return checkedJson(cm.data[key]);
  }
  const caps = await config('iacstack-capabilities', 'capabilities.json');
  const enabled = platformCapabilities(caps, trusted.configRevision, now, trusted.read091);
  if (!enabled.catalog || !trusted.pins.length) return { enabled, caps, entries: [] };
  const raw = await config(label.parse(trusted.audience), 'catalog.json');
  return { enabled, caps, entries: platformCatalog(raw, trusted.configRevision, trusted.pins) };
}

const field = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,62}$/)
  .refine(publicKey);
const fields = z.record(field, z.unknown());
const hints = {
  title: z.string().max(128).optional(),
  description: z.string().max(512).optional(),
};
const rule = z
  .object({
    type: z.enum(['string', 'integer', 'number', 'boolean', 'array', 'object']),
    required: z.boolean().optional(),
    default: inputValue.optional(),
    enum: z.array(inputValue).min(1).max(128).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    maxLength: z.number().int().min(0).max(256).optional(),
    pattern: z.string().max(256).optional(),
    items: z.unknown().optional(),
    properties: fields.optional(),
    ...hints,
  })
  .strict();

// Recursively validate the entire public schema, even for omitted parameters.
function parameter(
  raw: unknown,
  depth = 1,
): (value: InputValue | undefined) => InputValue | undefined {
  valid(depth <= 8);
  const r = rule.parse(raw);
  valid(
    (r.type === 'array') === (r.items !== undefined) && (r.type === 'object') === !!r.properties,
  );
  valid(r.type === 'string' || (r.maxLength === undefined && r.pattern === undefined));
  valid(
    ['integer', 'number'].includes(r.type) || (r.minimum === undefined && r.maximum === undefined),
  );
  valid((r.minimum ?? -Infinity) <= (r.maximum ?? Infinity));
  const item = r.items !== undefined ? parameter(r.items, depth + 1) : undefined;
  const props = r.properties ? schema(r.properties, depth + 1) : undefined;
  const pattern = r.pattern !== undefined ? RE2JS.compile(r.pattern) : undefined;
  const validate = (value: InputValue): InputValue => {
    if (item) {
      valid(Array.isArray(value));
      return value.map((v) => {
        const result = item(v);
        valid(result !== undefined);
        return result;
      });
    }
    if (props) return props(inputMap.parse(value));
    if (r.type === 'number' || r.type === 'integer') {
      valid(
        typeof value === 'number' &&
          (r.type === 'number' || Number.isSafeInteger(value)) &&
          value >= (r.minimum ?? -Infinity) &&
          value <= (r.maximum ?? Infinity),
      );
    } else if (r.type === 'string') {
      valid(
        typeof value === 'string' &&
          Array.from(value).length <= (r.maxLength ?? 256) &&
          (!pattern || pattern.matcher(value).find()),
      );
    } else valid(typeof value === 'boolean');
    return value;
  };
  // The upstream parser compares enum literals before applying nested defaults.
  if (r.enum) {
    valid(new Set(r.enum.map(canonical)).size === r.enum.length);
    r.enum.forEach(validate);
  }
  function resolve(value: InputValue | undefined) {
    if (value === undefined) value = r.default;
    if (value === undefined) {
      valid(!r.required);
      return;
    }
    valid(!r.enum || r.enum.some((v) => equal(v, value)));
    return validate(value);
  }
  if (r.default !== undefined) resolve(r.default);
  return resolve;
}
function schema(raw: unknown, depth = 1) {
  const definitions = Object.entries(fields.parse(raw));
  valid(definitions.length <= 32);
  const rules = new Map(definitions.map(([key, r]) => [key, parameter(r, depth)]));
  return (values: Record<string, InputValue>) => {
    valid(Object.keys(values).every((k) => rules.has(k)));
    const result: Record<string, InputValue> = {};
    for (const [key, parse] of rules) {
      const next = parse(Object.hasOwn(values, key) ? values[key] : undefined);
      if (next !== undefined) result[key] = next;
    }
    valid(Buffer.byteLength(canonical(result)) <= 32768);
    return inputMap.parse(result);
  };
}
const logical = label.max(32);
const catalog = z.object({
  schema: z.literal('iacstack.io/catalog/v1'),
  configRevision,
  entries: z
    .array(
      templateRef.extend({
        ...hints,
        parameters: fields,
        childIDs: z.array(logical).min(1).max(16),
        dependencies: z.record(logical, z.array(logical).max(16)).optional(),
      }),
    )
    .max(1024),
});
const pin = templateRef.extend({ commit: sha });
export type Pin = z.infer<typeof pin>;

// The public catalog does not contain the Git commit. A separately reviewed
// platform pin binds the projection to the immutable package, never to a branch.
export function verifyPackage(trusted: Pin, commit: string, bytes: string, entry: unknown) {
  const p = pin.parse(trusted);
  requireThat(commit === p.commit && 'sha256:' + sha256(bytes) === p.digest);
  const packageView = z
    .object({
      apiVersion: z.literal('catalog.iacstack.io/v1'),
      name: label,
      version: exactVersion,
      parameters: fields,
      stacks: z
        .array(z.object({ id: logical, spec: z.object({ sourceRef: z.object({ version: sha }) }) }))
        .min(1)
        .max(16),
    })
    .parse(checkedJson(bytes));
  const publicView = catalog.shape.entries.element.parse(entry);
  requireThat(
    packageView.name === p.name &&
      packageView.version === p.version &&
      publicView.name === p.name &&
      publicView.version === p.version &&
      publicView.digest === p.digest &&
      equal(packageView.parameters, publicView.parameters) &&
      equal(packageView.stacks.map((s) => s.id).sort(), [...publicView.childIDs].sort()),
  );
  schema(publicView.parameters);
}
export function platformCatalog(raw: unknown, revision: string, allowlist: Pin[]) {
  checkKeys(raw);
  valid(Buffer.byteLength(JSON.stringify(raw)) <= 131072);
  const view = catalog.parse(raw);
  requireThat(view.configRevision === revision);
  const seen = new Set<string>();
  return view.entries.filter((e) => {
    const allowed = allowlist.filter((p) => p.name === e.name && p.version === e.version);
    if (!allowed.length) return false;
    const key = e.name + '/' + e.version;
    requireThat(
      !seen.has(key) &&
        allowed.length === 1 &&
        pin.parse(allowed[0]).digest === e.digest &&
        new Set(e.childIDs).size === e.childIDs.length &&
        Object.entries(e.dependencies ?? {}).every(
          ([key, deps]) =>
            e.childIDs.includes(key) &&
            new Set(deps).size === deps.length &&
            deps.every((d) => d !== key && e.childIDs.includes(d)),
        ),
    );
    seen.add(key);
    schema(e.parameters);
    return true;
  });
}

const scope = z
  .object({
    tenant: label,
    user: z.string().min(1),
    grant: id,
    groupUid: id.optional(),
    cluster: label,
    namespace: label,
    policy: digest,
    configRevision,
    pin,
    delivery: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('git'), base: sha, repository: digest, root: label }).strict(),
      z
        .object({
          mode: z.literal('kubernetesIntent'),
          exclusive: z.literal(true),
          admissionVerified: z.literal(true),
          expires: z.iso.datetime(),
        })
        .strict(),
    ]),
  })
  .strict();
type Scope = z.infer<typeof scope>;
export const compositionOrder = z
  .object({
    model: z.literal('composition'),
    name: label,
    templateRef,
    parameters: inputMap.default({}),
  })
  .strict();
export function previewComposition(
  trusted: Scope,
  capabilities: unknown,
  view: unknown,
  raw: unknown,
  now = Date.now(),
  read091 = false,
) {
  const s = scope.parse(trusted);
  supported(platformCapabilities(capabilities, s.configRevision, now, read091).composition);
  if (s.delivery.mode === 'kubernetesIntent') permit(Date.parse(s.delivery.expires) > now);
  checkKeys(raw);
  const input = compositionOrder.parse(raw);
  const [entry] = platformCatalog(view, s.configRevision, [s.pin]);
  permit(
    entry &&
      input.templateRef.name === entry.name &&
      input.templateRef.version === entry.version &&
      input.templateRef.digest === entry.digest,
  );
  // Defaults belong to Controller rendering, never to the admitted spec.
  schema(entry.parameters)(input.parameters);
  const parameters = input.parameters;
  const intent = {
    apiVersion,
    kind: 'IaCStackComposition',
    metadata: { namespace: s.namespace, name: input.name },
    spec: { templateRef: input.templateRef, parameters, suspend: false },
  };
  const content = canonical(intent) + '\n';
  return {
    intent,
    content,
    specDigest: 'sha256:' + sha256(canonical(intent.spec)),
    childIDs: entry.childIDs,
    stamp: hash([s, entry, content]),
    scope: s,
    validationScope: 'PublicSchema' as const,
  };
}
type Preview = ReturnType<typeof previewComposition>;
type Delivery =
  | { mode: 'git'; task: string; scm: Review }
  | { mode: 'kubernetesIntent'; create: (path: string, body: unknown) => Promise<unknown> };
const positive = z.number().int().positive().safe();
const parent = z.object({
  apiVersion: z.literal(apiVersion),
  kind: z.literal('IaCStackComposition'),
  metadata: z.object({
    name: label,
    namespace: label,
    uid: id,
    generation: positive,
    deletionTimestamp: z.never().optional(),
  }),
  spec: z.unknown(),
});
function admitted(preview: Preview, raw: unknown) {
  const { metadata: m, spec } = parent.parse(raw);
  requireThat(
    m.generation === 1 &&
      m.namespace === preview.scope.namespace &&
      m.name === preview.intent.metadata.name &&
      equal(spec, preview.intent.spec),
  );
  return m;
}
// Only the fenced worker may call this after live reauthorization and preflight.
// No child endpoint, conflict repair or second transport is accepted here.
export async function deliverComposition(
  stamp: string,
  refresh: () => Promise<Preview>,
  port: Delivery,
) {
  const preview = await refresh(),
    { scope: s, intent, content } = preview;
  requireThat(preview.stamp === stamp && canonical(intent) + '\n' === content);
  const d = s.delivery;
  permit(d.mode === port.mode);
  if (port.mode === 'git' && d.mode === 'git') {
    const path = [d.root, s.cluster, s.namespace, intent.metadata.name + '.yaml'].join('/');
    const { url } = await publishFiles(
      { ...s, actor: s.user },
      [{ name: intent.metadata.name, path, content }],
      port.task,
      port.scm,
      'consume',
      d.base,
    );
    return { state: 'proposed' as const, url };
  }
  permit(port.mode === 'kubernetesIntent' && d.mode === 'kubernetesIntent');
  const response = await port.create(
    prefix(s.namespace) + 'iacstackcompositions?fieldValidation=Strict',
    intent,
  );
  const { uid, generation } = admitted(preview, response);
  // The create response is a receipt only. The catalog commit must still be
  // observed on that same UID before the parent can be treated as correlated.
  return { state: 'awaitingReadback' as const, uid, generation };
}
const child = z.object({
  id: logical,
  name: label,
  uid: id.optional(),
  generation: positive.optional(),
  observedGeneration: positive.optional(),
  phase: id,
  reason: id.optional(),
  sequence: positive.optional(),
  observedAt: z.iso.datetime().optional(),
});
const status = z.object({
  observedGeneration: positive,
  template: z.object({ commit: sha, digest: artifact, version: exactVersion }),
  phase: id,
  children: z.array(child).max(16),
  conditions: z.array(z.object({ type: id, status: id, observedGeneration: positive })).max(32),
});
export function observeComposition(
  preview: Preview,
  receipt: { uid: string; generation: number },
  raw: unknown,
) {
  const m = admitted(preview, raw);
  requireThat(m.uid === receipt.uid && m.generation === receipt.generation, 409, 'IdentityChanged');
  const s = z.object({ status }).parse(raw).status,
    p = preview.scope.pin;
  requireThat(
    s.observedGeneration === m.generation &&
      s.template.commit === p.commit &&
      s.template.version === p.version &&
      s.template.digest === p.digest,
  );
  const ids = new Set(s.children.map((c) => c.id));
  requireThat(
    ids.size === s.children.length &&
      s.children.every((c) => preview.childIDs.includes(c.id)) &&
      new Set(s.children.map((c) => c.name)).size === s.children.length,
  );
  const children = s.children.filter((c) => !!c.uid);
  requireThat(new Set(children.map((c) => c.uid)).size === children.length);
  const ready = s.conditions.filter((c) => c.type === 'Ready');
  const complete =
    children.length === preview.childIDs.length &&
    s.phase === 'Ready' &&
    ready.length === 1 &&
    ready[0].status === 'True' &&
    ready[0].observedGeneration === m.generation &&
    children.every(
      (c) => c.phase === 'Ready' && c.generation && c.generation === c.observedGeneration,
    );
  return {
    complete,
    phase: !complete && s.phase === 'Ready' ? 'Unknown' : s.phase,
    children: s.children,
  };
}
