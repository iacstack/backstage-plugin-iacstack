import { address, type FlowTarget } from './flow';
import { supportsNativeBindings, matchesRuntimePins } from './versions';
import { snapshot } from './snapshot';
import { authorizedEntries } from './audience';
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
import { encodeV1Alpha1 } from './wire';
import { canonical, protectedKey, validMap } from './native';
import type { nativeRuntime } from './libraries';
import { LibraryAccess, Session, selectLibrary, sourceOf, targetOf } from './libraries';
import type { RepoScope } from './scm';
import { openProposal, publishFiles } from './gitops';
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
  outputOnly,
  ref,
  resolveValues,
  sha256,
  slug,
  validateGraph,
  values,
} from './offering';

const target = { cluster: label, namespace: label };
const designFields = { mode: z.literal('design'), definition, base: ref.optional() };
const draft = { ...target, ...designFields };
const order = { service: slug, values };
export const request = z.discriminatedUnion('mode', [
  z.object(draft).strict(),
  z.object({ ...target, mode: z.literal('consume'), ref, ...order }).strict(),
]);
export const simulation = z.object({ ...draft, ...order }).strict();
const standalone = z.object({ catalog: slug, ...designFields }).strict();
const actions = z.discriminatedUnion('mode', [
  standalone,
  z
    .object({
      catalog: slug,
      destination: slug.optional(),
      mode: z.literal('consume'),
      ref,
      ...order,
    })
    .strict(),
]);
type CatalogAccess = {
  destinationId?: string;
  runtime?: z.infer<typeof nativeRuntime>;
  scope: RepoScope & { team?: string; environment?: string };
  grant: Pick<Access['grant'], 'user' | 'catalogVersions'>;
  allowed: Access['allowed'];
  library?: LibraryAccess;
  context?: Record<string, Literal>;
};
export function libraryView(a: LibraryAccess): CatalogAccess {
  return {
    library: a,
    scope: sourceOf(a),
    grant: { user: a.user, catalogVersions: a.grant.catalogVersions },
    allowed: (v) => v === a.grant.mode,
  };
}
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
export function visible(a: CatalogAccess) {
  const config = a.scope.catalog?.registry;
  permit(
    config && (a.library || a.allowed('fleet')) && (a.allowed('consume') || a.allowed('design')),
  );
  if (a.library?.config.audience)
    return authorizedEntries(a.library, config.entries, a.destinationId);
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
export function lookup(a: CatalogAccess, r: Reference) {
  const pin = visible(a).find((e) => keyOf(e) === keyOf(r));
  permit(pin && pin.digest === r.digest);
  return pin;
}
export function lifecycle(a: CatalogAccess, r: Reference) {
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
    uses: digest.optional(),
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
export function search(a: CatalogAccess, raw: unknown) {
  const entries = visible(a),
    filter = query.parse(raw),
    q = filter.q?.toLowerCase().trim() ?? '';
  const keys = ['kind', 'technology', 'category', 'domain', 'owner', 'version'] as const;
  const permittedUse =
    !filter.uses || entries.some((e) => e.kind === 'Offering' && e.digest === filter.uses);
  const filtered = entries.filter(
    (e) =>
      permittedUse &&
      (!filter.uses ||
        (e.kind === 'GoldenPath' && e.requires?.some((r) => r.digest === filter.uses))) &&
      keys.every((k) => !filter[k] || filter[k] === e[k]) &&
      (!filter.tag || e.tags?.includes(filter.tag)) &&
      [e.id, e.title, e.description ?? ''].some((s) => s.toLowerCase().includes(q)),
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
      .map(({ commit: _commit, requires, ...m }) => ({
        ...m,
        ...(m.kind === 'GoldenPath' && requires && !a.library?.config.audience
          ? { offeringCount: requires.length }
          : {}),
      })),
    facets: Object.fromEntries([
      ...keys.map((k) => [
        k,
        Array.from(new Set(entries.map((e) => e[k]).filter((v) => v !== undefined)))
          .sort()
          .slice(0, 48),
      ]),
      [
        'tag',
        Array.from(new Set(entries.flatMap((e) => e.tags ?? [])))
          .sort()
          .slice(0, 48),
      ],
    ]),
  };
}
async function load(a: CatalogAccess, r: Reference, scm: Read, internal?: Pin) {
  const pin = internal ?? lookup(a, r);
  permit(pin.digest === r.digest && keyOf(pin) === keyOf(r));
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
    requireThat(hash(pin[k] ?? null) === hash(def[k] ?? null));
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
async function resolve(a: CatalogAccess, def: Definition, scm: Read, root?: Pin) {
  const catalog = a.scope.catalog?.registry;
  permit(catalog);
  const checkSource = (o: Offering) => {
    permit(o.source.repository === a.scope.catalog?.module || ('wireProfile' in o && a.library));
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
      const viaPath =
        root && root.kind === 'GoldenPath' && a.library?.config.audience && a.allowed('consume');
      const internal = viaPath
        ? catalog.entries.find((p) => keyOf(p) === key && p.digest === n.offering.digest)
        : undefined;
      if (viaPath)
        permit(
          internal &&
            a.library?.nodes
              ?.get(root.digest)
              ?.some((x) => x.name === n.name && x.offering.digest === n.offering.digest),
        );
      if (modules.has(key)) {
        permit(pins.some((p) => keyOf(p) === key && p.digest === n.offering.digest));
        continue;
      }
      const child = await load(a, n.offering, scm, internal);
      valid(child.def.kind === 'Offering');
      checkSource(child.def);
      modules.set(key, child.def);
      pins.push(child.pin);
    }
    validateGraph(def, modules);
  }
  const result = { def, modules, pins };
  const samples = a.library?.config.samples;
  for (const node of graph(result)) {
    for (const [k, b] of Object.entries(node.parameters)) {
      if ('context' in b) {
        if (samples)
          valid(
            Object.hasOwn(samples, b.context) &&
              fits(node.module.schema.properties[k], samples[b.context]),
          );
        else
          valid(
            ['service', 'environment', 'owner'].includes(b.context) &&
              node.module.schema.properties[k].type === 'string',
          );
      }
    }
  }
  for (const pattern of [def.namePattern, def.displayPattern])
    if (pattern)
      for (const [, key] of pattern.matchAll(/\{context\.([a-z0-9_]+)\}/g))
        valid(samples && Object.hasOwn(samples, key));
  if (def.namePattern || def.displayPattern) identitiesOf(result, 'x', samples ?? {});
  return result;
}
export async function reopen(a: CatalogAccess, r: Reference, scm: Read) {
  const { def, pin, text } = await load(a, r, scm);
  const result = await resolve(a, def, scm, pin);
  result.pins.unshift(pin);
  return { ...result, original: text };
}
function graph(r: Resolution) {
  const def = r.def;
  return def.kind === 'GoldenPath'
    ? def.stacks.map((n) => ({ ...n, module: r.modules.get(keyOf(n.offering))! }))
    : [
        {
          name: 'instance',
          module: def,
          dependsOn: [] as string[],
          parameters: Object.fromEntries(
            Object.keys(def.schema.properties).map((k) => [
              k,
              def.contexts?.[k] ? { context: def.contexts[k] } : { expose: true as const },
            ]),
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
    ...('wireProfile' in n.module
      ? {
          reconciliation: n.module.reconciliation,
          ...(n.module.outputs ? { outputs: n.module.outputs } : {}),
        }
      : {}),
    schema: exposed(
      n.module.schema,
      Object.keys(n.parameters).filter((k) => 'expose' in n.parameters[k]),
    ),
  }));
  return { fields, shared: r.def.kind === 'GoldenPath' ? r.def.shared : undefined };
}
export async function details(a: CatalogAccess, raw: unknown, scm: Read) {
  const r = ref.parse(raw),
    resolved = await reopen(a, r, scm);
  const form = formOf(resolved);
  const restricted = a.library?.config.audience && a.allowed('consume') && r.kind === 'GoldenPath';
  return {
    form: restricted
      ? {
          ...form,
          fields: form.fields.map(({ name, dependsOn, schema }) => ({
            name,
            title: name,
            dependsOn,
            schema,
          })),
        }
      : form,
    lifecycle: lifecycle(a, r),
    ...(a.allowed('design')
      ? { definition: resolved.def, modules: Array.from(resolved.modules.values()) }
      : {}),
  };
}
function file(name: string, path: string, obj: unknown, native = false) {
  const content = native
    ? stringify(obj, { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' })
    : stringify(obj, { lineWidth: 0 });
  valid(Buffer.byteLength(content) <= 32768);
  return { name, path, content };
}
function identitiesOf(
  r: Resolution,
  service: string,
  context: Record<string, Literal | undefined>,
) {
  const def = r.def;
  const expand = (pattern: string, node: string) =>
    pattern.replace(/\{([^}]+)\}/g, (_, key: string) => {
      if (key === 'instance') return service;
      if (key === 'id') return def.id;
      if (key === 'node') return node;
      const k = key.slice(8);
      const v = context[k];
      valid(Object.hasOwn(context, k) && v !== undefined);
      return String(v);
    });
  const stack = (node: string) =>
    label.parse(
      expand(
        def.namePattern ?? (def.kind === 'Offering' ? '{instance}' : '{instance}-{node}'),
        node,
      ),
    );

  const names = new Set<string>();
  return new Map(
    graph(r).map(({ name: node }) => {
      const name = stack(node);
      valid(!names.has(name));
      names.add(name);
      const display = def.displayPattern && expand(def.displayPattern, node);
      if (display !== undefined)
        valid(display.length <= 128 && !!display.trim() && /^[a-zA-Z0-9 _.-]+$/.test(display));

      return [node, { name, display }] as const;
    }),
  );
}
export function render(a: CatalogAccess, r: Resolution, params: Order) {
  const s = a.scope;
  permit(s.catalog?.registry && s.cluster && s.namespace);
  const { service, values } = params;
  const used = new Set<string>();
  const shared =
    r.def.kind === 'GoldenPath' ? resolveValues(r.def.shared, values, 'shared', used) : {};
  const context: Record<string, Literal | undefined> = a.library
    ? (a.context ?? a.library.config.samples)
    : { service, owner: s.team, environment: s.environment };
  const identities = identitiesOf(r, service, context);
  const stack = (node: string) => identities.get(node)!.name;
  const files = graph(r).map((n) => {
    const { name, display } = identities.get(n.name)!;
    const schema = n.module.schema,
      inputs: Record<string, Literal> = {},
      inputRefs: Record<string, { stack: string; output: string }> = {};
    for (const [key, p] of Object.entries(schema.properties)) {
      const b = n.parameters[key],
        k = n.name + '.' + key;
      if ('output' in b) {
        inputRefs[key] = { stack: stack(b.output.stack), output: b.output.name };
        continue;
      }
      if ('expose' in b && !outputOnly(p)) used.add(k);
      const v =
        'fixed' in b
          ? b.fixed
          : 'context' in b
            ? context[b.context]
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
      inputs[key] = v;
    }
    const hasRefs = Object.keys(inputRefs).length > 0;
    const source = n.module.source;
    if ('wireProfile' in n.module) {
      const o = n.module;
      valid(validMap(inputs));
      for (const [key, rule] of Object.entries(o.allowedOverrides ?? {})) {
        const prop = o.schema.properties[key];
        valid(
          !!prop &&
            Object.hasOwn(inputs, key) &&
            !protectedKey.test(key) &&
            !key.endsWith('_ref') &&
            !Object.hasOwn(o.contexts ?? {}, key),
        );
        valid(rule.enum.every((value) => fits(prop, value) && validMap({ [key]: value }, true)));
        const choices = new Set(rule.enum.map(canonical));
        valid(choices.size === rule.enum.length && choices.has(canonical(inputs[key])));
      }
      if (a.library?.grant.mode !== 'design') {
        const runtime = a.runtime;
        const pin = r.pins.find((p) => keyOf(p) === keyOf(o));
        permit(
          a.library &&
            runtime &&
            pin &&
            matchesRuntimePins(runtime, 'destination') &&
            runtime.offerings.includes(pin.digest) &&
            (!o.allowedOverrides || runtime.overrideOfferings?.includes(pin.digest)) &&
            runtime.engines.includes(o.source.engine),
        );
        if (o.outputs || hasRefs || o.executionData) {
          permit(
            supportsNativeBindings(runtime.version) &&
              runtime.claimProtocol === 'ControllerClaimV1',
          );
        }
        if ('driftCheckMode' in o.reconciliation && o.reconciliation.driftCheckMode === 'ReadOnly')
          permit(runtime.checker);
      }
    }
    const spec = {
      sourceRef: { repository: source.repository, path: source.path, version: source.revision },
      workflowRef: { name: source.workflow },
      lifecycle: { deletionPolicy: 'Retain' },
      ...('wireProfile' in n.module
        ? {
            reconciliation: n.module.reconciliation,
            inputs,
            ...(hasRefs ? { inputRefs } : {}),
            ...(n.module.outputs ? { outputs: Object.keys(n.module.outputs) } : {}),
            ...(n.module.executionData ? { executionData: n.module.executionData } : {}),
            ...(n.module.allowedOverrides ? { allowedOverrides: n.module.allowedOverrides } : {}),
          }
        : { inputs: encodeV1Alpha1(inputs) }),
      ...(n.dependsOn.length ? { dependsOn: n.dependsOn.map((d) => ({ name: stack(d) })) } : {}),
    };
    const metadata = {
      name,
      namespace: s.namespace,
      annotations: {
        ...(display ? { 'portal.iacstack.io/display-name': display } : {}),
        'portal.iacstack.io/catalog-digest': sha256(
          r.original ?? stringify(r.def, { lineWidth: 0 }),
        ),
      },
      labels: {
        'iacstack.io/service': service,
        ...(s.team ? { 'iacstack.io/team': s.team } : {}),
        ...(s.environment ? { 'iacstack.io/environment': s.environment } : {}),
        'portal.iacstack.io/catalog-id': r.def.id,
        'portal.iacstack.io/catalog-version': r.def.version,
        'portal.iacstack.io/catalog-kind': r.def.kind,
      },
    };
    return file(
      name,
      [s.root ?? 'infra', s.cluster, s.namespace, name + '.yaml'].join('/'),
      {
        apiVersion,
        kind: 'IaCStack',
        metadata,
        spec,
      },
      'wireProfile' in n.module,
    );
  });
  valid(Object.keys(values).every((k) => used.has(k)));
  return files;
}
async function checkedDraft(
  a: CatalogAccess,
  input: Pick<z.infer<typeof standalone>, 'definition' | 'base'>,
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
    const existing = current.find((p) => keyOf(p) === keyOf(d));
    if (existing) lookup(a, existing);
    requireThat(!existing, 409, 'AlreadyExists');
    permit(input.base || !current.some((p) => p.id === d.id && p.kind === d.kind));
  }
  const resolved = await resolve(a, d, scm);
  return { resolved, original };
}
export async function simulate(a: CatalogAccess, raw: unknown, scm: Read) {
  checkKeys(raw);
  const input = simulation.parse(raw);
  permit(input.cluster === a.scope.cluster && input.namespace === a.scope.namespace);
  return simulateChecked(a, input, scm);
}
async function simulateChecked(
  a: CatalogAccess,
  input: Order & Pick<z.infer<typeof standalone>, 'definition' | 'base'>,
  scm: Read,
) {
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
export async function catalogPreview(a: CatalogAccess, raw: unknown, scm: Review) {
  checkKeys(raw);
  const input = request.parse(raw);
  permit(input.cluster === a.scope.cluster && input.namespace === a.scope.namespace);
  return previewChecked(a, input, scm, scm, a.scope);
}
async function previewChecked(
  a: CatalogAccess,
  input: z.infer<typeof request> | z.infer<typeof actions>,
  scm: Review,
  output: Review | undefined,
  destinationScope: RepoScope,
  flow?: FlowTarget,
) {
  const s = a.scope,
    g = destinationScope.catalog;
  permit(a.allowed(input.mode) && (g || !output) && s.catalog?.registry);
  supported(scm.revision && (!output || output.revision));
  const sourceRevision = await scm.revision();
  requireThat(!a.library?.revision || sourceRevision === a.library.revision);
  const revision = !output || scm === output ? sourceRevision : await output.revision!();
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
  // Resolve only server-approved tuples. Re-run for every Scaffolder submission.
  for (const module of r.modules.values()) {
    if ('wireProfile' in module) {
      supported(scm.resolveRelease);
      const { repository, release, revision } = module.source;
      requireThat(
        (await scm.resolveRelease(repository, release)) === revision,
        409,
        'SourceRevisionChanged',
      );
    }
  }
  for (const pin of [...r.pins, ...(original?.pins ?? [])]) {
    requireThat(sha256(await scm.read(pathFor(pin), sourceRevision)) === pin.digest);
  }
  const destination = flow
    ? address(flow)
    : !g
      ? 'Kubernetes · ' + s.cluster + '/' + s.namespace
      : (g.host ?? 'github.com') + '/' + g.owner + '/' + g.repository + '@' + g.branch;
  const stamp = hash([
    ...(a.library?.grant.history
      ? [a.library.grant.history, a.library.grant.id, a.destinationId]
      : []),
    ...(a.runtime ? [a.runtime] : []),
    ...(a.library?.config.audience
      ? [a.library.config.audience, a.library.grant, a.destinationId]
      : []),
    a.grant.user,
    g?.provider,
    ...(flow ? [flow] : []),
    ...(g?.publishing ? [g.publishing] : []),
    ...(a.library
      ? [
          a.library.config.id,
          a.library.config.source,
          sourceRevision,
          a.library.grant.subject,
          a.context,
          s.root,
          s.cluster,
          s.namespace,
        ]
      : []),
    destination,
    revision,
    s.team,
    s.environment,
    g?.module ?? s.catalog.module,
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
    ...(a.library ? { sourceRevision } : {}),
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

export async function libraryPreview(
  session: Session,
  raw: unknown,
  repo: Repository,
  simulateOnly = false,
  submit?: { stamp: string; task: string },
) {
  checkKeys(raw);
  if (simulateOnly) {
    const draft = standalone.extend(order).strict().parse(raw);
    const a = await snapshot(selectLibrary(session, draft.catalog), repo);
    permit(a.grant.mode === 'design' && !submit);
    const view = libraryView(a);
    return simulateChecked(
      { ...view, scope: { ...view.scope, cluster: 'simulation', namespace: 'example' } },
      draft,
      await repo(view.scope),
    );
  }
  const input = actions.parse(raw);
  const a = await snapshot(selectLibrary(session, input.catalog), repo);
  permit(a.grant.mode === input.mode);
  const view = libraryView(a);
  const target = input.mode === 'consume' ? targetOf(a, input.destination) : undefined;
  const scope = target?.scope ?? view.scope;
  const source = await repo(view.scope);
  const direct = target?.delivery === 'kubernetesIntent';
  if (direct)
    permit(
      !submit &&
        a.grant.history?.direct.includes(target.key) &&
        session.verbs?.has('submitIntent') &&
        target.policy &&
        Date.parse(target.policy.expires) > Date.now(),
    );
  if (target?.flow)
    permit(!submit && a.grant.history?.own && session.verbs?.has('requests.readOwn'));
  const output = direct || target?.flow ? undefined : target ? await repo(scope) : source;
  const principal = target
    ? {
        ...view,
        destinationId: target.key,
        context: target.values,
        runtime: target.runtime,
        scope: {
          ...view.scope,
          cluster: scope.cluster,
          namespace: scope.namespace,
          root: scope.root,
        },
      }
    : view;
  const preview = await previewChecked(principal, input, source, output, scope, target?.flow);
  if (target?.flow) {
    supported(source.revision);
    requireThat((await source.revision()) === preview.sourceRevision);
    if (a.revision) {
      const current = await snapshot(selectLibrary(session, input.catalog), repo);
      requireThat(current.revision === a.revision && hash(current.config) === hash(a.config));
    }
  }
  if (!submit)
    return direct
      ? { ...preview, files: preview.files.map((f) => ({ ...f, path: f.name })) }
      : preview;
  permit(output);
  requireThat(preview.stamp === submit.stamp);
  // The provider checks the destination head again at publication.
  // Recheck the independent definition repository after all pin reads.
  if (target) {
    supported(source.revision);
    requireThat((await source.revision()) === preview.sourceRevision);
  }
  if (a.revision) {
    const current = await snapshot(selectLibrary(session, input.catalog), repo);
    requireThat(current.revision === a.revision && hash(current.config) === hash(a.config));
  }
  return publishFiles(
    { ...scope, actor: session.user },
    preview.files,
    submit.task,
    output,
    input.mode,
    preview.revision,
  );
}
