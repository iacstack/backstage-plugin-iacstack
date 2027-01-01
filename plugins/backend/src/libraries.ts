import { flowPublishing, flowTarget } from './flow';
import { publishing } from './publishing';
import { supportsNativeBindings, releaseProfiles } from './versions';
import { audience } from './audience';
import type { Reference } from './offering';
import type { Config } from '@backstage/config';
import { z } from 'zod';
import { access, permit, settings, Scope, Verb, Access } from './access';
import { hash, dns, label } from './contract';
import { binding, contextKey, entitlement, literal, registry, slug, checkKeys } from './offering';
import type { RepoScope } from './scm';

const git = z
  .object({
    provider: z.enum(['registered', 'github', 'gitlab']),
    publishing: publishing.optional(),
    host: dns.refine((h) => h.includes('.') && new URL('https://' + h).hostname === h),
    owner: label,
    repository: label,
    branch: label,
  })
  .strict();
const context = z
  .record(contextKey, literal)
  .refine((c) => Object.keys(c).length <= 64)
  .default({});
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const nativeRuntime = z
  .object({
    bundle: z.literal(releaseProfiles['v0.8.5'].readers.manifest),
    version: z.enum(['v0.8.0', 'v0.8.5', 'v0.8.7']).optional(),
    sourceRevision: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .optional(),
    claimProtocol: z.literal('ControllerClaimV1').optional(),
    revision: sha256,
    controller: sha256,
    runner: sha256,
    crds: sha256,
    readersVerified: z.literal(true),
    engines: z.array(z.enum(['argo', 'tekton'])).min(1),
    offerings: z.array(sha256).min(1),
    overrideOfferings: z.array(sha256).optional(),
    checker: z.boolean(),
  })
  .strict();
const destination = git
  .partial()
  .extend({
    publishing: z.union([publishing, flowPublishing]).optional(),
    delivery: z.enum(['git', 'kubernetesIntent']).optional(),
    policy: z
      .object({
        exclusive: z.literal(true),
        admissionVerified: z.literal(true),
        review: z.literal('preapproved'),
        expires: z.iso.datetime(),
        revision: sha256,
      })
      .strict()
      .optional(),
    id: slug,
    nativeRuntime: nativeRuntime.optional(),
    delegatedRuntime: nativeRuntime.omit({ offerings: true }).optional(),
    cluster: label,
    namespace: label,
    root: z
      .string()
      .max(100)
      .regex(/^infra(?:\/[a-z0-9][a-z0-9-]{0,40}){0,4}$/)
      .default('infra'),
    context,
  })
  .strict()
  .refine((d) =>
    d.delivery === 'kubernetesIntent'
      ? !!d.policy &&
        !!d.nativeRuntime &&
        supportsNativeBindings(d.nativeRuntime.version) &&
        d.nativeRuntime.claimProtocol === 'ControllerClaimV1' &&
        !d.host &&
        !d.owner &&
        !d.repository &&
        !d.provider &&
        !d.publishing &&
        !d.branch
      : !d.policy &&
        (d.publishing?.contract === 'scaffolder-flow/v1'
          ? !d.provider &&
            d.delivery === 'git' &&
            flowTarget.safeParse({
              host: d.host,
              owner: d.owner,
              repository: d.repository,
              branch: d.branch,
              publishing: d.publishing,
            }).success
          : (d.provider === 'registered') === !!d.publishing &&
            git.safeParse({
              provider: d.provider,
              publishing: d.publishing,
              host: d.host,
              owner: d.owner,
              repository: d.repository,
              branch: d.branch,
            }).success),
  );
const unique = (a: string[]) => new Set(a).size === a.length;
const rule = z
  .object({
    id: slug.optional(),
    groupUid: z.string().min(1).max(128).optional(),
    history: z
      .object({
        own: z.boolean(),
        group: z.boolean(),
        groupUid: z.string().min(1).max(128).optional(),
        direct: z.array(slug).default([]),
      })
      .strict()
      .optional(),
    subject: z.string().regex(/^(user|group):[a-z0-9._-]+\/[a-z0-9._-]+$/),
    mode: z.enum(['design', 'consume']),
    catalogVersions: z.array(entitlement).max(5000).optional(),
    destinations: z.array(slug).max(100).refine(unique).default([]),
    context,
  })
  .strict();
const library = z
  .object({
    id: slug,
    source: git,
    preloaded: z
      .object({
        file: z.string().min(1),
        digest: sha256,
        expires: z.iso.datetime(),
        reviewed: z.literal(true),
      })
      .strict()
      .optional(),
    scopedGrants: z.literal(true).optional(),
    module: binding.shape.repository,
    registry,
    audience: audience.optional(),
    reviewed: z
      .object({
        reviewers: z
          .array(z.string().regex(/^[a-zA-Z0-9-]{1,39}$/))
          .min(1)
          .max(50),
        owners: z
          .array(z.string().regex(/^[a-zA-Z0-9-]{1,39}$/))
          .min(1)
          .max(50),
      })
      .strict()
      .optional(),
    samples: context,
    destinations: z.array(destination).max(100).default([]),
    grants: z.array(rule).max(2000),
  })
  .strict()
  .refine((c) => {
    const host = c.module.split('/')[2];
    return (
      (!c.preloaded || (!c.reviewed && c.grants.every((g) => g.mode === 'consume'))) &&
      (!c.scopedGrants || (c.grants.every((g) => g.id) && unique(c.grants.map((g) => g.id!)))) &&
      c.grants.every(
        (g) =>
          !g.history ||
          (g.mode === 'consume' &&
            !!g.id &&
            (g.subject.startsWith('group:')
              ? !!g.history.groupUid
              : !g.history.group && !g.history.groupUid) &&
            g.history.direct.every(
              (id) =>
                g.destinations.includes(id) &&
                c.destinations.some((d) => d.id === id && d.delivery === 'kubernetesIntent'),
            )),
      ) &&
      (c.source.provider === 'registered') === !!c.source.publishing &&
      (host === c.source.host || host === 'github.com') &&
      c.registry.bindings.every(
        (b) =>
          b.repository === c.module ||
          (!!b.release &&
            (b.engine === 'argo' || b.engine === 'tekton') &&
            [c.source.host, 'github.com'].includes(b.repository.split('/')[2])),
      ) &&
      unique(c.destinations.map((d) => d.id)) &&
      unique(c.destinations.map((d) => d.cluster + '/' + d.namespace)) &&
      unique(c.grants.map((g) => g.subject)) &&
      (!c.audience || c.audience.catalog === c.id) &&
      (!c.reviewed ||
        (!c.audience &&
          ['github', 'registered'].includes(c.source.provider) &&
          c.registry.entries.length === 0)) &&
      c.destinations.every((d) => !d.delegatedRuntime || (c.reviewed && !d.nativeRuntime)) &&
      (!(c.audience || c.reviewed) ||
        (c.grants.every((g) => g.id && !g.catalogVersions) &&
          unique(c.grants.map((g) => g.id!)))) &&
      c.grants.every((g) =>
        g.mode === 'design'
          ? !g.destinations.length && !Object.keys(g.context).length
          : g.destinations.length > 0 &&
            g.destinations.every((key) =>
              c.destinations.some(
                (d) =>
                  d.id === key &&
                  (d.publishing?.contract !== 'scaffolder-flow/v1' || !!g.history?.own),
              ),
            ),
      )
    );
  });
export const libraries = z
  .array(library)
  .max(32)
  .refine((c) => {
    const targets = c.flatMap((x) => x.destinations);
    return (
      unique(c.map((x) => x.id)) &&
      targets.every(
        (d) =>
          d.delivery !== 'kubernetesIntent' ||
          targets.filter((t) => t.cluster === d.cluster && t.namespace === d.namespace).length ===
            1,
      )
    );
  });
type Library = z.infer<typeof library>;
export type LibraryAccess = {
  selector?: string;
  revision?: string;
  nodes?: Map<string, { name: string; offering: Reference }[]>;
  config: Library;
  grant: z.infer<typeof rule>;
  user: string;
};
export type Session = {
  verbs?: Set<Verb>;
  user: string;
  access: Access[];
  libraries?: LibraryAccess[];
  historyLibraries?: LibraryAccess[];
};

export function readSettings(config: Config) {
  const raw = config.getOptional('iacstack.catalogs') ?? [];
  checkKeys(raw);
  const catalogs = libraries.parse(raw);
  const scopes = config.has('iacstack.scopes') ? settings.parse(config.get('iacstack.scopes')) : [];
  for (const s of scopes) permit(!s.groups || !!s.groupGrants);
  for (const catalog of catalogs)
    for (const g of catalog.grants)
      if (g.subject.startsWith('group:'))
        permit(
          (g.groupUid || g.history?.groupUid) &&
            (!g.groupUid || !g.history || g.groupUid === g.history.groupUid),
        );
  for (const catalog of catalogs)
    for (const d of catalog.destinations) {
      permit(
        !scopes.some(
          (s) => s.platformLab && s.cluster === d.cluster && s.namespace === d.namespace,
        ),
      );
      if (d.delivery === 'kubernetesIntent') {
        const matching = scopes.filter(
          (s) => s.cluster === d.cluster && s.namespace === d.namespace,
        );
        permit(
          matching.length === 1 &&
            !matching[0].catalog &&
            supportsNativeBindings(matching[0].deployment.version) &&
            matching[0].deployment.version === d.nativeRuntime?.version,
        );
        permit(
          scopes.every(
            (s) =>
              s.api !== matching[0].api || s.namespace !== d.namespace || s.cluster === d.cluster,
          ),
        );
      }
    }
  permit(scopes.length || catalogs.length);
  return { scopes, catalogs };
}

// A missing ownership lookup must not hide a conflicting group grant.
export function verifiedOwnership(
  settings: { catalogs: Library[] },
  user: string,
  info?: { userEntityRef: string; ownershipEntityRefs: readonly string[] },
) {
  if (info?.userEntityRef === user) return new Set(info.ownershipEntityRefs);
  permit(!settings.catalogs.some((c) => c.grants.some((g) => g.subject.startsWith('group:'))));
  return new Set<string>();
}

export function session(
  { scopes, catalogs }: { scopes: Scope[]; catalogs: Library[] },
  user: string,
  verbs: Set<Verb>,
  ownership: Set<string>,
): Session {
  permit(/^user:[a-z0-9._-]+\/[a-z0-9._-]+$/.test(user) && user !== 'user:default/guest');
  const operational = access(scopes, user, verbs, ownership);
  const modes = new Set(operational.flatMap((a) => a.grant.actions));
  const active: LibraryAccess[] = [],
    historyLibraries: LibraryAccess[] = [];
  for (const config of catalogs) {
    const grants = config.grants.filter(
      (g) => g.subject === user || (g.subject.startsWith('group:') && ownership.has(g.subject)),
    );
    // Never combine partially overlapping roles, contexts or version allowlists.
    permit(
      grants.length <= 1 || (config.scopedGrants && grants.every((g) => g.mode === 'consume')),
    );
    for (const original of grants) {
      if (original.history) historyLibraries.push({ user, config, grant: original });
      modes.add(original.mode);
      if (!verbs.has(original.mode)) continue;
      const destinations = original.destinations.filter((id) => {
        const d = config.destinations.find((x) => x.id === id);
        return (
          d?.delivery !== 'kubernetesIntent' ||
          (original.history?.direct.includes(id) &&
            verbs.has('submitIntent') &&
            operational.some(
              (a) =>
                a.scope.cluster === d.cluster &&
                a.scope.namespace === d.namespace &&
                (!a.group || a.group === original.subject) &&
                a.allowed('submitIntent'),
            ))
        );
      });
      if (original.mode === 'consume' && !destinations.length) continue;
      const grant =
        destinations.length === original.destinations.length
          ? original
          : { ...original, destinations };
      const id =
        config.scopedGrants && grant.mode === 'consume'
          ? 'g-' + hash([config.id, grant.id, grant.subject]).slice(0, 24)
          : config.id;
      active.push({ user, config, grant, selector: id });
    }
  }
  permit(!(modes.has('design') && (modes.has('consume') || modes.has('template'))));
  permit(!(modes.has('decide') && (modes.has('design') || modes.has('consume'))));
  permit(unique(active.map((a) => a.selector!)));
  return { user, verbs, access: operational, libraries: active, historyLibraries };
}

// Request-local only. Compare effective decisions before disclosing a remote
// observation or invoking a writer after potentially slow catalog reads.
export function authorizationKey(principal: Session | Access[]) {
  const p: Session = Array.isArray(principal) ? { access: principal, user: '' } : principal;
  return hash([
    p.user,
    [...(p.verbs ?? [])].sort(),
    p.access.map((a) => [
      a.scope.cluster,
      a.scope.namespace,
      ...(a.scope.ordinaryStackLab ? [a.scope] : []),
      ...(a.scope.platformLab ? [a.scope.platformLab, a.scope.groupGrants] : []),
      a.group,
      a.grant,
      a.grant.actions?.filter((v) => a.allowed(v)),
    ]),
    p.libraries?.map((a) => [a.config.id, a.grant]),
    p.historyLibraries?.map((a) => [a.config.id, a.grant]),
  ]);
}

export function describe({ grant, config, selector }: LibraryAccess) {
  const design = grant.mode === 'design';
  return {
    id: selector ?? config.id,
    ...(grant.history ? { owner: grant.subject, catalogName: config.id } : {}),
    mode: grant.mode,
    ...(design
      ? {
          repository:
            config.source.host + '/' + config.source.owner + '/' + config.source.repository,
          branch: config.source.branch,
          contextKeys: Object.keys(config.samples),
        }
      : {
          destinations: config.destinations
            .filter((d) => grant.destinations.includes(d.id))
            .map((d) => ({
              id: d.id,
              cluster: d.cluster,
              namespace: d.namespace,
              repository:
                d.delivery === 'kubernetesIntent'
                  ? undefined
                  : d.host + '/' + d.owner + '/' + d.repository,
              delivery: d.delivery,
              branch: d.branch,
              root: d.root,
            })),
        }),
  };
}
export function selectLibrary(session: Session, id: unknown) {
  const a = session.libraries?.find((x) => (x.selector ?? x.config.id) === id);
  permit(a && a.user === session.user);
  return a;
}
export function sourceOf({ config }: LibraryAccess): RepoScope {
  return {
    catalog: { ...config.source, templates: [], module: config.module, registry: config.registry },
    purpose: 'design',
    ...(config.preloaded ? { preloaded: config.preloaded } : {}),
  };
}
export function targetOf(a: LibraryAccess, id?: string) {
  const { config, grant } = a;
  permit(grant.mode === 'consume');
  const authorized = config.destinations.filter((d) => grant.destinations.includes(d.id));
  const target =
    id === undefined && authorized.length === 1
      ? authorized[0]
      : authorized.find((t) => t.id === id);
  permit(target);
  const {
    cluster,
    namespace,
    context: fields,
    root,
    id: key,
    nativeRuntime: runtime,
    delegatedRuntime,
    delivery,
    policy,
    ...coordinates
  } = target;
  permit(Object.keys(grant.context).every((k) => !Object.hasOwn(fields, k)));
  permit(!delegatedRuntime || runtime);
  const values = { ...fields, ...grant.context };
  for (const k of Object.keys(values))
    permit(Object.hasOwn(config.samples, k) && typeof config.samples[k] === typeof values[k]);
  const flow =
    coordinates.publishing?.contract === 'scaffolder-flow/v1'
      ? flowTarget.parse(coordinates)
      : undefined;
  const scope: RepoScope = {
    catalog:
      delivery === 'kubernetesIntent' || flow
        ? undefined
        : { ...git.parse(coordinates), module: config.module, templates: [] },
    cluster,
    namespace,
    root,
    purpose: 'consume',
  };
  return {
    scope,
    key,
    values,
    runtime,
    ...(flow ? { flow } : {}),
    delivery: delivery ?? 'git',
    policy,
  };
}
