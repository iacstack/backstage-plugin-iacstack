import { ordinaryProfile, labRevision, reader091 } from './ordinaryProfile';
import { createHash } from 'node:crypto';
import { publishing } from './publishing';
import {
  supportsNativeBindings,
  experimental,
  matchesRuntimePins,
  releaseProfiles,
} from './versions';
import { z } from 'zod';
import { inputValue } from './native';
import { createPermission } from '@backstage/plugin-permission-common';
import { dns, label, Failure, requireThat } from './contract';
import { request } from 'node:https';
import { readFileSync } from 'node:fs';
import { goldenCatalog } from './blueprint';
import { registry, entitlement } from './offering';

const verbs = [
  'fleet',
  'detail',
  'execution',
  'history',
  'topology',
  'logs',
  'artifact',
  'requests',
  'reconcile',
  'run',
  'retry',
  'review',
  'decide',
  'check',
  'template',
  'design',
  'consume',
  'requests.readOwn',
  'requests.readImpact',
  'requests.readAttempts',
  'requests.readGroup',
  'submitIntent',
  'observeIntent',
] as const;
export type Verb = (typeof verbs)[number];
export const permissions = verbs.map((v) =>
  createPermission({
    name: 'iacstack.' + v,
    attributes: {
      action: [
        'run',
        'check',
        'retry',
        'decide',
        'template',
        'design',
        'consume',
        'submitIntent',
      ].includes(v)
        ? 'create'
        : v === 'reconcile'
          ? 'update'
          : 'read',
    },
  }),
);
export const origin = z.string().refine((s) => {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && s === u.origin;
  } catch {
    return false;
  }
});
const grant = z
  .object({
    user: z.string().regex(/^user:[a-z0-9._-]+\/[a-z0-9._-]+$/),
    identity: z
      .string()
      .regex(/^(?:system:serviceaccount:[a-z0-9-]+:[a-z0-9-]+|portal:[a-z0-9._-]+)$/),
    tokenFile: z.string().min(1),
    actions: z.array(z.enum(verbs)),
    provenance: z.boolean().optional(),
    groupGrant: label.optional(),
    reviewerGroupUid: z.string().min(1).max(128).optional(),
    reviewerGroup: z
      .string()
      .regex(/^group:[a-z0-9._-]+\/[a-z0-9._-]+$/)
      .optional(),
    catalogVersions: z.array(entitlement).max(5000).optional(),
    targets: z
      .array(
        z
          .object({
            name: dns,
            workflow: label,
            authorizedRunner: z.string().optional(),
            reviewContext: z
              .object({
                uid: z.string().min(1).max(128),
                generation: z.number().int().positive().safe(),
                workflowUID: z.string().min(1).max(128),
                planID: z.string().min(1).max(128),
                nodeID: z.string().min(1).max(128),
                reviewDigest: z
                  .string()
                  .regex(/^[a-f0-9]{64}$/)
                  .optional(),
                requestId: z.uuid().optional(),
                squad: z
                  .string()
                  .regex(/^group:[a-z0-9._-]+\/[a-z0-9._-]+$/)
                  .optional(),
                risk: z.enum(['low', 'medium', 'high', 'critical']).optional(),
              })
              .strict()
              .optional(),
            native: z
              .object({
                uid: z.string().min(1),
                generation: z.number().int().positive().safe(),
                integrationHash: z.string().regex(/^[a-f0-9]{64}$/),
                engine: z.enum(['argo', 'tekton']),
                operations: z
                  .array(
                    z.enum([
                      'run',
                      'reconcile',
                      'review',
                      'decide',
                      'check',
                      'retry',
                      'publications',
                    ]),
                  )
                  .min(1),
                values: z.record(z.string(), z.array(inputValue).min(1).max(16)),
              })
              .strict()
              .optional(),
            values: z.record(z.string(), z.array(z.string()).max(100)).default({}),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .refine(
    (g) =>
      !!g.reviewerGroup === !!g.reviewerGroupUid &&
      (!g.reviewerGroup || g.actions.includes('review')),
  );
// An explicit, temporary loopback attestation. This is never a release profile.
export { labRevision };
const developmentLab = z
  .object({
    profile: z.literal('lab'),
    hostVerified: z.literal(true),
    revision: z.literal(labRevision),
    expires: z.iso.datetime(),
    managerPID: z.number().int().positive().safe(),
    managerSHA256: z.string().regex(/^[a-f0-9]{64}$/),
    capabilitiesUID: z.uuid(),
    audience: label,
    configRevision: z.string().min(1).max(128),
    pins: z
      .array(
        z
          .object({
            name: label,
            version: z
              .string()
              .max(64)
              .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
            digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
            commit: z.string().regex(/^[a-f0-9]{40}$/),
          })
          .strict(),
      )
      .min(1)
      .max(64),
    direct: z
      .object({
        kind: z.literal('IaCStackComposition'),
        exclusive: z.literal(true),
        admissionVerified: z.literal(true),
      })
      .strict()
      .optional(),
  })
  .strict();
// The published linux/amd64 manager is a separate, direct-only lab input.
// Keep the I6 and ordinary Git contracts unchanged. discoverLab verifies the
// executable of the running PID on each read, in addition to API discovery.
const labProfile = z.discriminatedUnion('profile', [
  developmentLab,
  developmentLab.extend({
    ...reader091,
    profile: z.literal('lab-091-read'),
    direct: developmentLab.shape.direct.unwrap(),
  }),
  developmentLab.extend({
    profile: z.literal('lab-090-direct'),
    revision: z.literal('a9a4388f424331988d95db924b5165f1f4cdeb76'),
    managerSHA256: z.literal('9561e34b36d2f0b17d33acc7071eac66f9cff34f63e89536fdfd7454bda3e4d9'),
    direct: developmentLab.shape.direct.unwrap(),
  }),
]);
const scope = z
  .object({
    cluster: label,
    namespace: label,
    environment: label,
    team: label,
    platformLab: labProfile.optional(),
    ordinaryStackLab: ordinaryProfile.optional(),
    sharedNamespace: z.literal(true).optional(),
    groupGrants: z
      .array(
        z
          .object({
            id: label,
            subject: z.string().regex(/^group:[a-z0-9._-]+\/[a-z0-9._-]+$/),
            uid: z.string().min(1).max(128),
            actions: z.array(z.enum(verbs)).min(1),
          })
          .strict(),
      )
      .min(1)
      .max(64)
      .optional(),
    groups: z
      .array(z.string().regex(/^group:[a-z0-9._-]+\/[a-z0-9._-]+$/))
      .max(64)
      .optional(),
    catalog: z
      .object({
        provider: z
          .enum(['registered', 'github', 'gitlab', 'bitbucketCloud', 'bitbucketServer', 'azure'])
          .optional(),
        publishing: publishing.optional(),
        host: dns.optional(),
        owner: label,
        repository: label,
        branch: label,
        module: z.string().regex(/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/),
        revision: z
          .string()
          .regex(/^[a-f0-9]{40}$/)
          .optional(),
        aliases: z
          .object({ network: label, ec2: label, database: label, ansible: label })
          .strict()
          .optional(),
        templates: z.array(z.enum(['instance', 'environment'])).default([]),
        golden: goldenCatalog.optional(),
        registry: registry.optional(),
      })
      .strict()
      .optional(),
    entities: z.array(z.string()),
    api: origin,
    caFile: z.string().optional(),
    deployment: z.object({
      native: z
        .object({
          bundle: z.literal('4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c'),
          readersVerified: z.literal(true),
          revision: z.string().regex(/^[a-f0-9]{40}$/),
          controllerSHA256: z.string().regex(/^[a-f0-9]{64}$/),
          crdsSHA256: z.string().regex(/^[a-f0-9]{64}$/),
          runnerSHA256: z.string().regex(/^[a-f0-9]{64}$/),
          integrationHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1),
        })
        .strict()
        .optional(),
      namespace: label,
      name: dns,
      version: z.string(),
      image: z
        .string()
        .regex(/^[a-z0-9.:-]+\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/)
        .optional(),
    }),
    grants: z.array(grant),
    workflowNamespaces: z.array(label).default([]),
    publishedLogs: z.array(label).default([]),
    artifacts: z
      .array(
        label.refine(
          (v) => !/(?:tfstate|saved-plan|secret|credential|kubeconfig|tfplan|private-key)/i.test(v),
        ),
      )
      .default([]),
    tektonReviews: z
      .array(
        z
          .object({
            stackUID: z.string().min(1).max(128),
            workflowUID: z.string().min(1).max(128),
            planID: z.string().regex(/^[a-f0-9]{64}$/),
            content: z.string().min(1).max(262144),
          })
          .strict(),
      )
      .max(32)
      .optional(),
    argo: origin.optional(),
    links: z
      .object({
        workflow: origin.optional(),
        gitops: origin.optional(),
        // Explicit, reviewed evidence imported by the host. Never trust a URL on a Stack.
        receipts: z
          .array(
            z
              .object({
                uid: z.string().uuid(),
                name: dns,
                generation: z.number().int().positive(),
                revision: z.string().regex(/^[0-9a-f]{40}$/),
                review: z
                  .object({
                    number: z.number().int().positive().safe(),
                    head: z.string().regex(/^[0-9a-f]{40}$/),
                    task: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
                  })
                  .strict()
                  .optional(),
                sync: z.object({ namespace: label, application: label }).strict().optional(),
              })
              .strict(),
          )
          .max(5000)
          .default([]),
      })
      .strict()
      .optional(),
    reports: z.object({ plan: label.optional(), policy: label.optional() }).strict().optional(),
    argoCaFile: z.string().optional(),
    sourceHosts: z.array(z.string()).default([]),
  })
  .strict();
export const settings = z
  .array(scope)
  .min(1)
  .max(40)
  .superRefine((items, ctx) => {
    const scopes = new Set<string>(),
      bindings = new Map<string, string>();
    const authors = new Set<string>(),
      requesters = new Set<string>(),
      reviewers = new Set<string>(),
      operators = new Set<string>();
    for (const s of items) {
      const key = s.cluster + '/' + s.namespace;
      const duplicate = () =>
        ctx.addIssue({ code: 'custom', message: 'Ambiguous scope or identity' });
      if (scopes.has(key)) duplicate();
      const ordinary = s.ordinaryStackLab;
      if (
        ordinary &&
        (!/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(s.api) ||
          !s.caFile ||
          !s.sharedNamespace ||
          s.platformLab ||
          s.catalog ||
          s.argo ||
          s.links ||
          s.reports ||
          s.tektonReviews ||
          s.workflowNamespaces.length ||
          s.publishedLogs.length ||
          s.artifacts.length ||
          s.deployment.version !== (ordinary.profile === 'kind-091' ? 'v0.9.1' : 'v0.9.0') ||
          s.deployment.native ||
          !s.deployment.image?.endsWith('@sha256:' + ordinary.artifacts.controllerManifest) ||
          items.some((t) => t !== s && t.api === s.api && t.namespace === s.namespace) ||
          s.grants.some(
            (g) =>
              !g.provenance ||
              g.targets.length ||
              g.actions.length !== 1 ||
              g.actions[0] !== 'observeIntent' ||
              g.catalogVersions ||
              g.reviewerGroup,
          ))
      )
        ctx.addIssue({ code: 'custom', message: 'Invalid isolated stack observation scope' });
      const lab = s.platformLab;
      if (
        lab &&
        (!/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(s.api) ||
          !s.caFile ||
          s.sharedNamespace ||
          s.deployment.version !== (lab.profile === 'lab-091-read' ? 'v0.9.1' : 'v0.9.0') ||
          s.deployment.native ||
          s.deployment.image ||
          !!s.catalog === !!lab.direct ||
          s.catalog?.templates.length ||
          s.catalog?.registry ||
          s.catalog?.golden ||
          new Set(lab.pins.map((p) => p.name + '/' + p.version)).size !== lab.pins.length ||
          items.some((t) => t !== s && t.api === s.api && t.namespace === s.namespace) ||
          s.grants.some(
            (g) =>
              g.targets.length ||
              g.actions.some(
                (v) =>
                  ![
                    'consume',
                    'requests.readOwn',
                    'requests.readGroup',
                    'observeIntent',
                    'requests.readAttempts',
                    'requests.readImpact',
                    ...(lab.direct && lab.profile !== 'lab-091-read' ? ['submitIntent'] : []),
                  ].includes(v),
              ),
          ))
      )
        ctx.addIssue({ code: 'custom', message: 'Invalid isolated Controller laboratory scope' });
      const rules = s.groupGrants ?? [];
      if (
        new Set(rules.map((r) => r.id)).size !== rules.length ||
        rules.some((r) => !s.groups?.includes(r.subject)) ||
        (rules.length && s.groups?.some((group) => !rules.some((r) => r.subject === group))) ||
        s.grants.some((g) => g.groupGrant && !rules.some((r) => r.id === g.groupGrant))
      )
        duplicate();
      // A namespace list can expose unrelated objects. Shared scopes are named reads only.
      if (s.sharedNamespace && s.grants.some((g) => g.actions.some((a) => a !== 'observeIntent')))
        ctx.addIssue({
          code: 'custom',
          message: 'Shared namespace requires request-only observation',
        });

      if (s.catalog) {
        if (
          (s.catalog.templates.length || s.catalog.golden) &&
          (!s.catalog.revision || !s.catalog.aliases || Object.keys(s.catalog.aliases).length !== 4)
        )
          ctx.addIssue({
            code: 'custom',
            message: 'Legacy catalog requires its exact revision and aliases',
          });
        const { host, provider, module } = s.catalog;
        if (s.catalog.registry?.bindings.some((b) => b.repository !== module))
          ctx.addIssue({
            code: 'custom',
            message: 'The binding must pin the approved module repository',
          });
        const source = module.split('/')[2];
        if (
          (provider === 'registered') !== !!s.catalog?.publishing ||
          (host === undefined) !== (provider === undefined) ||
          (host &&
            (!URL.canParse('https://' + host) ||
              new URL('https://' + host).hostname !== host ||
              !host.includes('.'))) ||
          (source !== 'github.com' && (source !== host || !s.sourceHosts.includes(source)))
        )
          ctx.addIssue({ code: 'custom', message: 'SCM host or module outside scope' });
      }
      scopes.add(key);
      if (bindings.has(s.cluster) && bindings.get(s.cluster) !== s.api) duplicate();
      bindings.set(s.cluster, s.api);
      const seen = new Set<string>();
      for (const g of s.grants) {
        if (seen.has(g.user) || new Set(g.targets.map((t) => t.name)).size !== g.targets.length)
          duplicate();
        seen.add(g.user);
        if (g.actions.includes('design')) authors.add(g.user);
        if (
          g.actions.includes('consume') ||
          g.actions.includes('template') ||
          g.actions.includes('submitIntent')
        )
          requesters.add(g.user);
        if (authors.has(g.user) && requesters.has(g.user)) duplicate();
        const id = s.api + '/' + g.identity;
        if (bindings.has(id) && bindings.get(id) !== g.user) duplicate();
        bindings.set(id, g.user);
        if (g.actions.includes('decide')) reviewers.add(g.user);
        if (g.actions.some((v) => v === 'run' || v === 'retry' || v === 'reconcile'))
          operators.add(g.user);
        if (
          reviewers.has(g.user) &&
          (operators.has(g.user) || authors.has(g.user) || requesters.has(g.user))
        )
          duplicate();
      }
    }
  });
export type Scope = z.infer<typeof scope>;
export type Grant = z.infer<typeof grant>;
export type Access = {
  mine?: boolean;
  scope: Scope;
  grant: Grant;
  group?: string;
  allowed: (v: Verb) => boolean;
};
export function labActive(a: Access) {
  const lab = a.scope.platformLab;
  if (!lab) return false;
  const remaining = Date.parse(lab.expires) - Date.now();
  return remaining > 0 && remaining <= 3600000;
}
export function access(
  scopes: Scope[],
  user: string,
  decisions: Set<Verb>,
  ownership?: Set<string>,
): Access[] {
  return scopes.flatMap((scope) => {
    const mapped = scope.grants.find((g) => g.user === user);
    if (!mapped || (scope.groups && !scope.groups.some((g) => ownership?.has(g)))) return [];
    // No combination of partial, overlapping group grants. Each scope still uses
    // the named user's own Kubernetes subject and individual action ceiling.
    const selected = scope.groupGrants?.filter(
      (g) => ownership?.has(g.subject) && (!mapped.groupGrant || mapped.groupGrant === g.id),
    );
    if (selected && selected.length !== 1) return [];
    const grant = selected
      ? { ...mapped, actions: mapped.actions.filter((a) => selected[0].actions.includes(a)) }
      : mapped;

    return grant.actions.length
      ? [
          {
            scope,
            grant,
            group: selected?.[0].subject,
            mine: scope.groups?.some((g) => ownership?.has(g)),
            allowed: (v: Verb) =>
              (!grant.reviewerGroup || ownership?.has(grant.reviewerGroup) === true) &&
              grant.actions.includes(v) &&
              decisions.has(v),
          },
        ]
      : [];
  });
}
export function permit(ok: unknown): asserts ok {
  requireThat(ok, 403, 'Forbidden');
}
export function supported(ok: unknown): asserts ok {
  requireThat(ok, 422, 'Unsupported');
}
export function valid(ok: unknown): asserts ok {
  requireThat(ok, 400, 'InvalidInput');
}
export type Call = (
  path: string,
  method?: string,
  body?: unknown,
  text?: boolean,
) => Promise<unknown>;

// Fixed HTTPS origins only. No redirects, raw provider errors or unbounded reads.
export function connection(base: string, token: string, ca?: Buffer, signal?: AbortSignal): Call {
  return async (path, method = 'GET', body, plain = false) => {
    const url = new URL(path, base);
    requireThat(
      path.startsWith('/') &&
        url.origin === base &&
        url.pathname === path.split('?')[0] &&
        !/%|\\/.test(url.pathname) &&
        !url.hash,
      400,
      'InvalidInput',
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const fail = () => reject(new Failure(503, 'Unavailable'));
        const req = request(
          base + path,
          {
            method,
            ca,
            signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
            headers: {
              'User-Agent': 'iacstack-backstage',
              Authorization: 'Bearer ' + token,
              'Content-Type':
                method === 'PATCH' ? 'application/json-patch+json' : 'application/json',
            },
          },
          (res) => {
            const status = res.statusCode ?? 500;
            if (status < 200 || status >= 300) {
              res.destroy();
              reject(
                new Failure(
                  status === 401 ? 403 : status,
                  status === 404
                    ? 'NotFound'
                    : status === 403 || status === 401
                      ? 'Forbidden'
                      : status === 409
                        ? 'Conflict'
                        : status === 422
                          ? 'InvalidInput'
                          : 'Unavailable',
                ),
              );
              return;
            }
            const chunks: Buffer[] = [];
            let bytes = 0;
            res.on('data', (chunk: Buffer) => {
              bytes += chunk.length;
              if (bytes > (plain ? 256 * 1024 : 8 * 1024 * 1024)) {
                reject(
                  plain ? new Failure(413, 'EvidenceTooLarge') : new Failure(503, 'Unavailable'),
                );
                res.destroy();
              } else chunks.push(chunk);
            });
            res.on('error', fail);
            res.on('end', () => {
              try {
                const value = Buffer.concat(chunks).toString('utf8');
                resolve(plain ? value : JSON.parse(value));
              } catch {
                fail();
              }
            });
          },
        );
        req.on('error', fail);
        req.end(body === undefined ? undefined : JSON.stringify(body));
      });
    } finally {
      clearTimeout(timer);
    }
  };
}
export const resources = {
  stack: 'iacstacks',
  run: 'iacstackrunrequests',
  approval: 'iacstackapprovals',
  slot: 'iacstackreconcilerequests',
};
export const prefix = (ns: string) =>
  '/apis/iacstack.io/v1alpha1/namespaces/' + label.parse(ns) + '/';
const listSchema = z.object({
  items: z.array(z.unknown()),
  metadata: z.object({ continue: z.string().optional() }),
});
export async function list(call: Call, path: string, selector?: string) {
  const items: unknown[] = [];
  let cursor = '';
  for (let i = 0; i < 10; i++) {
    const query = new URLSearchParams({
      limit: '100',
      ...(selector ? { labelSelector: selector } : {}),
      ...(cursor ? { continue: cursor } : {}),
    });
    const page = listSchema.parse(await call(path + '?' + query));
    items.push(...page.items);
    cursor = page.metadata.continue ?? '';
    if (!cursor) break;
  }
  return { items, partial: !!cursor };
}
export async function client(a: Access, signal?: AbortSignal) {
  const { scope: s, grant: g } = a;
  const token = readFileSync(g.tokenFile, 'utf8').trim();
  permit(token.length > 0 && !/\s/.test(token));
  const ca = s.caFile ? readFileSync(s.caFile) : undefined;
  if (s.ordinaryStackLab)
    permit(ca && createHash('sha256').update(ca).digest('hex') === s.ordinaryStackLab.caSHA256);
  const call = connection(s.api, token, ca, signal);
  const who = z
    .object({
      status: z.object({
        userInfo: z.object({ username: z.string(), groups: z.array(z.string()).optional() }),
      }),
    })
    .parse(
      await call('/apis/authentication.k8s.io/v1/selfsubjectreviews', 'POST', {
        apiVersion: 'authentication.k8s.io/v1',
        kind: 'SelfSubjectReview',
      }),
    ).status.userInfo;
  permit(who.username === g.identity && !who.groups?.includes('system:masters'));
  return {
    ...a,
    call,
    base: prefix(s.namespace),
    argo: s.argo
      ? connection(s.argo, token, s.argoCaFile ? readFileSync(s.argoCaFile) : undefined, signal)
      : undefined,
  };
}
export type Client = Awaited<ReturnType<typeof client>>;
export async function can(
  c: Client,
  verb: string,
  resource: string,
  name?: string,
  group = 'iacstack.io',
  namespace = c.scope.namespace,
) {
  const r = await c.call('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', 'POST', {
    apiVersion: 'authorization.k8s.io/v1',
    kind: 'SelfSubjectAccessReview',
    spec: {
      resourceAttributes: {
        namespace,
        group,
        resource,
        verb,
        name,
      },
    },
  });
  return z
    .object({
      status: z.object({
        allowed: z.boolean(),
        denied: z.boolean().optional(),
        evaluationError: z.string().optional(),
      }),
    })
    .parse(r).status;
}
export async function authorized(c: Client, verb: string, resource: string, name?: string) {
  try {
    const r = await can(c, verb, resource, name);
    return r.allowed && !r.denied && !r.evaluationError;
  } catch {
    return false;
  }
}
// Legacy release pins stay independent of the native profiles.
export const controllerVersion = 'v0.6.0';
export const candidateRevision = 'ec20cee51f28b1d1ff482939f8c433f3ed59cad6';
export const candidateImage =
  'ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802';
// Metadata alone does not authorize any operation.
export const controllerCompatibility = Object.freeze({
  legacy: Object.freeze({
    version: controllerVersion,
    revision: candidateRevision,
    image: candidateImage,
  }),
  native: Object.freeze({ version: 'v0.8.0', status: 'development' }),
  experimental,
  releaseProfiles,
  composition: Object.freeze({ version: 'v0.8.5', status: 'development' }),
});
export function isNative(version?: string): version is 'v0.8.0' | 'v0.8.5' | 'v0.8.7' {
  return version === controllerCompatibility.native.version || supportsNativeBindings(version);
}
export const retryResource = 'iacstackretryrequests';
export const retryKind = 'IaCStackRetryRequest';
export async function compatible(c: Client) {
  return (await runtime(c)) === controllerVersion;
}
// Never infer a controller version from a mutable tag or partial rollout.
export const checkResource = 'iacstackcheckrequests';
// Discovery metadata only. Claim is technical and never a portal operation.
export const nativeFamilies = {
  [resources.stack]: 'IaCStack',
  [resources.run]: 'IaCStackRunRequest',
  [resources.approval]: 'IaCStackApproval',
  [resources.slot]: 'IaCStackReconcileRequest',
  [retryResource]: retryKind,
  [checkResource]: 'IaCStackCheckRequest',
  iacstackclaims: 'IaCStackClaim',
};
export async function runtime(c: Client, forCheck = false) {
  const d = c.scope.deployment;
  const native =
    isNative(d.version) &&
    d.native?.readersVerified === true &&
    d.image?.endsWith('@sha256:' + d.native.controllerSHA256) &&
    matchesRuntimePins(
      {
        version: d.version,
        sourceRevision: d.native.revision,
        controller: d.native.controllerSHA256,
        runner: d.native.runnerSHA256,
        crds: d.native.crdsSHA256,
      },
      'deployment',
    );
  if (!native && (d.version !== controllerVersion || !d.image || d.image !== candidateImage))
    return;
  try {
    const [raw, discovery] = await Promise.all([
      c.call('/apis/apps/v1/namespaces/' + d.namespace + '/deployments/' + d.name),
      c.call('/apis/iacstack.io/v1alpha1'),
    ]);
    const dep = z
      .object({
        metadata: z.object({ generation: z.number(), deletionTimestamp: z.never().optional() }),
        status: z.object({
          observedGeneration: z.number(),
          updatedReplicas: z.number(),
          readyReplicas: z.number(),
          replicas: z.number(),
        }),
        spec: z.object({
          replicas: z.number().positive(),
          template: z.object({
            spec: z.object({
              containers: z.array(z.object({ name: z.string(), image: z.string() })),
            }),
          }),
        }),
      })
      .parse(raw);
    const v = dep.status,
      n = dep.spec.replicas;
    const schema = z.object({
      groupVersion: z.string().optional(),
      resources: z.array(
        z.object({
          name: z.string(),
          namespaced: z.boolean().optional(),
          kind: z.string().optional(),
          verbs: z.array(z.string()).optional(),
        }),
      ),
    });
    const api = schema.parse(discovery);
    const complete = (group: typeof api, version: string) =>
      group.groupVersion === 'iacstack.io/' + version &&
      Object.entries(nativeFamilies).every(([name, kind]) => {
        const matches = group.resources.filter((r) => r.name === name);
        return matches.length === 1 && matches[0].namespaced === true && matches[0].kind === kind;
      });
    if (supportsNativeBindings(d.version)) {
      for (const version of releaseProfiles[d.version].served) {
        const group =
          version === 'v1alpha1' ? api : schema.parse(await c.call('/apis/iacstack.io/' + version));
        if (!complete(group, version)) return;
      }
    }
    if (
      forCheck &&
      (!native ||
        !api.resources.some(
          (r) =>
            r.name === checkResource &&
            r.namespaced &&
            r.kind === 'IaCStackCheckRequest' &&
            r.verbs?.includes('get') &&
            r.verbs.includes('create'),
        ))
    )
      return;
    const names = api.resources.map((r) => r.name);
    const image = dep.spec.template.spec.containers.find((k) => k.name === 'controller')?.image;
    if (!(
      Object.values(resources).every((r) => names.includes(r)) &&
      dep.metadata.generation === v.observedGeneration &&
      v.readyReplicas === n &&
      v.updatedReplicas === n &&
      v.replicas === n &&
      !!image
    ))
      return;
    const retry = api.resources.find((r) => r.name === retryResource);
    if (
      image === d.image &&
      api.groupVersion === 'iacstack.io/v1alpha1' &&
      retry?.kind === retryKind &&
      retry.namespaced &&
      retry.verbs?.includes('get') &&
      retry.verbs.includes('create')
    )
      return native ? d.version : controllerVersion;
  } catch {
    return;
  }
}
