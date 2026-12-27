import type { Config } from '@backstage/config';
import { z } from 'zod';
import { access, permit, settings, Scope, Verb, Access } from './access';
import { dns, label } from './contract';
import { binding, contextKey, entitlement, literal, registry, slug, checkKeys } from './offering';
import type { RepoScope } from './scm';

const git = z
  .object({
    provider: z.enum(['github', 'gitlab']),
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
    bundle: z.literal('4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c'),
    version: z.enum(['v0.8.0', 'v0.8.5']).optional(),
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
  .extend({
    id: slug,
    nativeRuntime: nativeRuntime.optional(),
    cluster: label,
    namespace: label,
    root: z
      .string()
      .max(100)
      .regex(/^infra(?:\/[a-z0-9][a-z0-9-]{0,40}){0,4}$/)
      .default('infra'),
    context,
  })
  .strict();
const unique = (a: string[]) => new Set(a).size === a.length;
const rule = z
  .object({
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
    module: binding.shape.repository,
    registry,
    samples: context,
    destinations: z.array(destination).max(100).default([]),
    grants: z.array(rule).max(2000),
  })
  .strict()
  .refine((c) => {
    const host = c.module.split('/')[2];
    return (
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
      c.grants.every((g) =>
        g.mode === 'design'
          ? !g.destinations.length && !Object.keys(g.context).length
          : g.destinations.length > 0 &&
            g.destinations.every((key) => c.destinations.some((d) => d.id === key)),
      )
    );
  });
export const libraries = z
  .array(library)
  .max(32)
  .refine((c) => unique(c.map((x) => x.id)));
type Library = z.infer<typeof library>;
export type LibraryAccess = { config: Library; grant: z.infer<typeof rule>; user: string };
export type Session = { user: string; access: Access[]; libraries?: LibraryAccess[] };

export function readSettings(config: Config) {
  const raw = config.getOptional('iacstack.catalogs') ?? [];
  checkKeys(raw);
  const catalogs = libraries.parse(raw);
  const scopes = config.has('iacstack.scopes') ? settings.parse(config.get('iacstack.scopes')) : [];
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
  const active: LibraryAccess[] = [];
  for (const config of catalogs) {
    const grants = config.grants.filter(
      (g) => g.subject === user || (g.subject.startsWith('group:') && ownership.has(g.subject)),
    );
    // Never combine partially overlapping roles, contexts or version allowlists.
    permit(grants.length <= 1);
    const grant = grants[0];
    if (!grant) continue;
    modes.add(grant.mode);
    if (verbs.has(grant.mode)) active.push({ user, config, grant });
  }
  permit(!(modes.has('design') && (modes.has('consume') || modes.has('template'))));
  permit(!(modes.has('decide') && (modes.has('design') || modes.has('consume'))));
  return { user, access: operational, libraries: active };
}

export function describe({ grant, config }: LibraryAccess) {
  const design = grant.mode === 'design';
  return {
    id: config.id,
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
              repository: d.host + '/' + d.owner + '/' + d.repository,
              branch: d.branch,
              root: d.root,
            })),
        }),
  };
}
export function selectLibrary(session: Session, id: unknown) {
  const a = session.libraries?.find((x) => x.config.id === id);
  permit(a && a.user === session.user);
  return a;
}
export function sourceOf({ config }: LibraryAccess): RepoScope {
  return {
    catalog: { ...config.source, templates: [], module: config.module, registry: config.registry },
    purpose: 'design',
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
    ...git
  } = target;
  permit(Object.keys(grant.context).every((k) => !Object.hasOwn(fields, k)));
  const values = { ...fields, ...grant.context };
  for (const k of Object.keys(values))
    permit(Object.hasOwn(config.samples, k) && typeof config.samples[k] === typeof values[k]);
  const scope: RepoScope = {
    catalog: { ...git, module: config.module, templates: [] },
    cluster,
    namespace,
    root,
    purpose: 'consume',
  };
  return { scope, key, values, runtime };
}
