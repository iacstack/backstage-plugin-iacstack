import { z } from 'zod';
import { stringify } from 'yaml';
import {
  Client,
  Access,
  authorized,
  client,
  compatible,
  permit,
  resources,
  supported,
  valid,
} from './access';
import { apiVersion, digest, hash, label, requireThat } from './contract';
import { openProposal } from './gitops';
import type { Repository, Review } from './scm';
import {
  Blueprint,
  Definition,
  Literal,
  Offering,
  Pin,
  Reference,
  Schema,
  checkKeys,
  checkBinding,
  checkedYaml,
  definition,
  fits,
  identity,
  keyOf,
  pathFor,
  ref,
  resolveValues,
  sha256,
  slug,
  validateGraph,
  values,
} from './offering';

const target = { cluster: label, namespace: label };
const draft = { ...target, mode: z.literal('design'), definition, base: ref.optional() };
const order = { service: slug, values };
export const request = z.discriminatedUnion('mode', [
  z.object(draft).strict(),
  z.object({ ...target, mode: z.literal('consume'), ref, ...order }).strict(),
]);
export const simulation = z.object({ ...draft, ...order }).strict();
type Order = { service: string; values: Record<string, Literal> };
type Read = Pick<Review, 'read'>;

export async function authorizeCatalog(c: Client) {
  permit(
    c.allowed('fleet') &&
      (c.allowed('consume') || c.allowed('design')) &&
      c.scope.catalog?.registry,
  );
  permit(await authorized(c, 'list', resources.stack));
  supported(await compatible(c));
}
export function visible(a: Access) {
  const config = a.scope.catalog?.registry;
  permit(config && a.allowed('fleet') && (a.allowed('consume') || a.allowed('design')));
  const allowed = a.grant.catalogVersions ? new Set(a.grant.catalogVersions) : undefined;
  const reachable = config.entries.filter((e) => !allowed || allowed.has(keyOf(e)));
  const offers = new Map(
    reachable.filter((e) => e.kind === 'Offering').map((p) => [keyOf(p), p.digest]),
  );
  return reachable.filter(
    (e) =>
      e.kind === 'Offering' ||
      (e.requires?.length && e.requires.every((r) => offers.get(keyOf(r)) === r.digest)),
  );
}
export function lookup(a: Access, r: Reference) {
  const pin = visible(a).find((e) => keyOf(e) === keyOf(r));
  permit(pin && pin.digest === r.digest);
  return pin;
}
export function lifecycle(a: Access, r: Reference) {
  const p = lookup(a, r);
  const newer = visible(a).some(
    (e) =>
      e.kind === p.kind && e.id === p.id && Number(e.version.slice(1)) > Number(p.version.slice(1)),
  );
  return { version: p.version, deprecated: p.deprecated ?? null, newer };
}
const query = z
  .object({
    q: z.string().max(96).optional(),
    page: z
      .string()
      .regex(/^[1-9][0-9]{0,3}$/)
      .optional(),
    sort: z.enum(['title', 'version', 'id']).default('title'),
    kind: identity.shape.kind.optional(),
    technology: slug.optional(),
    owner: slug.optional(),
    category: slug.optional(),
    domain: slug.optional(),
    tag: slug.optional(),
    version: identity.shape.version.optional(),
  })
  .strict();
export function search(a: Access, raw: unknown) {
  const entries = visible(a),
    filter = query.parse(raw),
    q = filter.q?.toLowerCase().trim() ?? '';
  const keys = ['kind', 'technology', 'category', 'domain', 'owner', 'version'] as const;
  const filtered = entries.filter(
    (e) =>
      keys.every((k) => !filter[k] || filter[k] === e[k]) &&
      (!filter.tag || e.tags.includes(filter.tag)) &&
      [e.id, e.title, e.description].some((s) => s.toLowerCase().includes(q)),
  );
  const sort = filter.sort;
  filtered.sort(
    (x, y) =>
      (sort === 'version'
        ? Number(y.version.slice(1)) - Number(x.version.slice(1))
        : x[sort].localeCompare(y[sort], 'en')) || keyOf(x).localeCompare(keyOf(y), 'en'),
  );
  const size = 12,
    page = Number(filter.page ?? 1);
  return {
    page,
    size,
    total: filtered.length,
    items: filtered
      .slice((page - 1) * size, page * size)
      .map(({ commit: _commit, requires: _requires, ...m }) => m),
    facets: Object.fromEntries([
      ...keys.map((k) => [
        k,
        Array.from(new Set(entries.map((e) => e[k])))
          .sort()
          .slice(0, 48),
      ]),
      [
        'tag',
        Array.from(new Set(entries.flatMap((e) => e.tags)))
          .sort()
          .slice(0, 48),
      ],
    ]),
  };
}
async function load(a: Access, r: Reference, scm: Read) {
  const pin = lookup(a, r);
  const text = await scm.read(pathFor(pin), pin.commit);
  requireThat(sha256(text) === pin.digest);
  const def = checkedYaml(text);
  requireThat(keyOf(def) === keyOf(pin));
  for (const k of [
    'title',
    'description',
    'technology',
    'domain',
    'category',
    'owner',
    'tags',
  ] as const)
    requireThat(hash(pin[k]) === hash(def[k]));
  if (def.kind === 'GoldenPath') {
    const actual = def.stacks.map((n) => keyOf(n.offering) + '/' + n.offering.digest);
    const declared = pin.requires?.map((x) => keyOf(x) + '/' + x.digest) ?? [];
    requireThat(hash([...new Set(actual)].sort()) === hash([...new Set(declared)].sort()));
  }
  return { def, pin, text };
}
export type Resolution = {
  def: Definition;
  modules: Map<string, Offering>;
  pins: Pin[];
  original?: string;
};
async function resolve(a: Access, def: Definition, scm: Read) {
  const catalog = a.scope.catalog?.registry;
  permit(catalog);
  const checkSource = (o: Offering) => {
    permit(o.source.repository === a.scope.catalog?.module);
    checkBinding(o, catalog);
  };
  const modules = new Map<string, Offering>(),
    pins: Pin[] = [];
  if (def.kind === 'Offering') {
    checkSource(def);
    modules.set(keyOf(def), def);
  } else {
    for (const n of def.stacks) {
      const key = keyOf(n.offering);
      if (modules.has(key)) {
        lookup(a, n.offering);
        continue;
      }
      const child = await load(a, n.offering, scm);
      valid(child.def.kind === 'Offering');
      checkSource(child.def);
      modules.set(key, child.def);
      pins.push(child.pin);
    }
    validateGraph(def, modules);
    for (const n of def.stacks)
      for (const [k, b] of Object.entries(n.parameters)) {
        if ('context' in b && b.context !== 'service') {
          const property = modules.get(keyOf(n.offering))!.schema.properties[k];
          valid(fits(property, b.context === 'owner' ? a.scope.team : a.scope.environment));
        }
      }
  }
  return { def, modules, pins };
}
export async function reopen(a: Access, r: Reference, scm: Read) {
  const { def, pin, text } = await load(a, r, scm);
  const result = await resolve(a, def, scm);
  result.pins.unshift(pin);
  return { ...result, original: text };
}
function graph(r: Resolution) {
  return r.def.kind === 'GoldenPath'
    ? r.def.stacks.map((n) => ({ ...n, module: r.modules.get(keyOf(n.offering))! }))
    : [
        {
          name: 'instance',
          module: r.def,
          dependsOn: [] as string[],
          parameters: Object.fromEntries(
            Object.keys(r.def.schema.properties).map((k) => [k, { expose: true as const }]),
          ) as Blueprint['stacks'][number]['parameters'],
        },
      ];
}
function exposed(s: Schema, keys: string[]): Schema {
  return {
    type: 'object',
    additionalProperties: false,
    properties: Object.fromEntries(keys.map((k) => [k, s.properties[k]])),
    required: s.required.filter((k) => keys.includes(k)),
  };
}
export function formOf(r: Resolution) {
  const fields = graph(r).map((n) => ({
    name: n.name,
    title: n.module.title,
    offering: n.module.id,
    version: n.module.version,
    dependsOn: n.dependsOn,
    schema: exposed(
      n.module.schema,
      Object.keys(n.parameters).filter((k) => 'expose' in n.parameters[k]),
    ),
  }));
  return { fields, shared: r.def.kind === 'GoldenPath' ? r.def.shared : undefined };
}
export async function details(a: Access, raw: unknown, scm: Read) {
  const r = ref.parse(raw),
    resolved = await reopen(a, r, scm);
  return {
    form: formOf(resolved),
    lifecycle: lifecycle(a, r),
    ...(a.allowed('design')
      ? { definition: resolved.def, modules: Array.from(resolved.modules.values()) }
      : {}),
  };
}
function file(name: string, path: string, obj: unknown) {
  const content = stringify(obj, { lineWidth: 0 });
  valid(Buffer.byteLength(content) <= 32768);
  return { name, path, content };
}
export function render(a: Access, r: Resolution, params: Order) {
  const s = a.scope,
    g = s.catalog;
  permit(g?.registry);
  const { service, values } = params;
  const used = new Set<string>();
  const shared =
    r.def.kind === 'GoldenPath' ? resolveValues(r.def.shared, values, 'shared', used) : {};
  const stack = (k: string) => label.parse(r.def.kind === 'Offering' ? service : service + '-' + k);
  const files = graph(r).map((n) => {
    const name = stack(n.name);
    const schema = n.module.schema,
      inputs: Record<string, string> = { service, owner: s.team, environment: s.environment };
    for (const [key, p] of Object.entries(schema.properties)) {
      const b = n.parameters[key],
        k = n.name + '.' + key;
      if ('expose' in b) used.add(k);
      const v =
        'fixed' in b
          ? b.fixed
          : 'context' in b
            ? inputs[b.context]
            : 'shared' in b
              ? shared[b.shared]
              : 'expose' in b
                ? (values[k] ?? p.default)
                : p.default;
      if (v === undefined) {
        valid(!schema.required.includes(key));
        continue;
      }
      valid(fits(p, v));
      inputs[key] = String(v);
    }
    const source = n.module.source;
    const spec = {
      sourceRef: { repository: source.repository, path: source.path, version: source.revision },
      workflowRef: { name: source.workflow },
      lifecycle: { deletionPolicy: 'Retain' },
      inputs,
      ...(n.dependsOn.length ? { dependsOn: n.dependsOn.map((d) => ({ name: stack(d) })) } : {}),
    };
    const metadata = {
      name,
      namespace: s.namespace,
      annotations: {
        'portal.iacstack.io/catalog-digest': sha256(
          r.original ?? stringify(r.def, { lineWidth: 0 }),
        ),
      },
      labels: {
        'iacstack.io/service': service,
        'iacstack.io/team': s.team,
        'iacstack.io/environment': s.environment,
        'portal.iacstack.io/catalog-id': r.def.id,
        'portal.iacstack.io/catalog-version': r.def.version,
        'portal.iacstack.io/catalog-kind': r.def.kind,
      },
    };
    return file(name, ['infra', s.cluster, s.namespace, name + '.yaml'].join('/'), {
      apiVersion,
      kind: 'IaCStack',
      metadata,
      spec,
    });
  });
  valid(Object.keys(values).every((k) => used.has(k)));
  return files;
}
async function checkedDraft(
  a: Access,
  input: z.infer<typeof request> & { mode: 'design' },
  scm: Read,
  editing: boolean,
) {
  permit(a.allowed('design'));
  const d = input.definition;
  const current = a.scope.catalog?.registry?.entries;
  permit(current);
  let original: Resolution | undefined;
  if (input.base) {
    original = await reopen(a, input.base, scm);
    valid(original.def.id === d.id && original.def.kind === d.kind);
    if (editing) valid(Number(d.version.slice(1)) > Number(original.def.version.slice(1)));
  }
  if (editing) {
    requireThat(!current.some((p) => keyOf(p) === keyOf(d)), 409, 'AlreadyExists');
    permit(input.base || !current.some((p) => p.id === d.id && p.kind === d.kind));
  }
  const resolved = await resolve(a, d, scm);
  return { resolved, original };
}
export async function simulate(a: Access, raw: unknown, scm: Read) {
  checkKeys(raw);
  const input = simulation.parse(raw);
  permit(input.cluster === a.scope.cluster && input.namespace === a.scope.namespace);
  const { resolved, original } = await checkedDraft(a, input, scm, false);
  return {
    files: render(
      a,
      original && hash(original.def) === hash(resolved.def) ? original : resolved,
      input,
    ),
    simulation: true,
  };
}
export async function catalogPreview(a: Access, raw: unknown, scm: Review) {
  checkKeys(raw);
  const input = request.parse(raw),
    s = a.scope,
    g = s.catalog;
  permit(
    a.allowed(input.mode) &&
      g?.registry &&
      s.cluster === input.cluster &&
      s.namespace === input.namespace,
  );
  supported(scm.revision);
  const revision = await scm.revision();
  let files, original: Resolution | undefined, r: Resolution;
  if (input.mode === 'design') {
    const draft = await checkedDraft(a, input, scm, true);
    r = draft.resolved;
    original = draft.original;
    files = [file(r.def.id, pathFor(r.def), r.def)];
  } else {
    r = await reopen(a, input.ref, scm);
    files = render(a, r, input);
  }
  for (const pin of [...r.pins, ...(original?.pins ?? [])]) {
    requireThat(sha256(await scm.read(pathFor(pin), revision)) === pin.digest);
  }
  const destination =
    (g.host ?? 'github.com') + '/' + g.owner + '/' + g.repository + '@' + g.branch;
  const stamp = hash([
    a.grant.user,
    g.provider,
    destination,
    revision,
    s.team,
    s.environment,
    g.module,
    input,
    original?.pins,
    r.pins,
    files,
  ]);
  return {
    destination,
    files,
    stamp,
    revision,
    ...(original
      ? {
          previous: {
            name: original.def.id,
            path: pathFor(original.def),
            content: original.original,
          },
        }
      : {}),
    ...(input.mode === 'design' ? { digest: sha256(files[0].content) } : {}),
  };
}
export async function submitCatalog(
  scopes: Access[],
  raw: unknown,
  task: string,
  repo: Repository,
) {
  checkKeys(raw);
  const { payload, stamp } = z.object({ payload: request, stamp: digest }).strict().parse(raw);
  const a = scopes.find(
    (x) => x.scope.cluster === payload.cluster && x.scope.namespace === payload.namespace,
  );
  permit(a && a.allowed(payload.mode));
  const c = await client(a);
  await authorizeCatalog(c);
  const scm = await repo(a.scope),
    p = await catalogPreview(c, payload, scm);
  requireThat(stamp === p.stamp);
  return openProposal(c, p.files, task, scm, payload.mode, p.revision);
}
