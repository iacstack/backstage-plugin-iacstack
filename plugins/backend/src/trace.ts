import { isDeepStrictEqual } from 'node:util';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { Client, permit } from './access';
import { Stack, stackReader, requireThat, label } from './contract';
import { workflow } from './evidence';
import type { Repository } from './scm';
import { ref, checkKeys } from './offering';
import { lifecycle, reopen } from './catalog';

const application = z.object({
  metadata: z.object({ namespace: label, name: label, deletionTimestamp: z.never().optional() }),
  spec: z.object({
    source: z.object({ repoURL: z.string(), path: z.string() }),
    sources: z.never().optional(),
    destination: z.object({
      namespace: label,
      server: z.literal('https://kubernetes.default.svc'),
    }),
  }),
  status: z.object({
    sync: z.object({ revision: z.string(), status: z.literal('Synced') }),
    resources: z.array(
      z.object({
        group: z.string().optional(),
        kind: z.string(),
        namespace: z.string().optional(),
        name: z.string(),
        status: z.string().optional(),
      }),
    ),
  }),
});
export type Trace = {
  workflow?: string;
  application?: string;
  commit?: string;
  revision?: string;
  proposal?: string;
  task?: string;
  lifecycle?: ReturnType<typeof lifecycle> & { id: string };
};
export async function trace(
  c: Client,
  s: Stack,
  rawSpec: unknown,
  repo: Repository,
  manifestRoot = 'infra',
): Promise<Trace> {
  permit(c.allowed('detail') && c.allowed('requests') && c.grant.provenance);
  const { links, catalog: g } = c.scope;
  const out: Trace = {};
  if (!links || s.metadata.namespace !== c.scope.namespace || s.metadata.deletionTimestamp)
    return out;
  const uid = s.status.execution?.workflowUID;
  if (links.workflow && uid && c.allowed('execution')) {
    try {
      const w = await workflow(c, s, uid);
      out.workflow = links.workflow + '/workflows/' + w.metadata.namespace + '/' + w.metadata.name;
    } catch {
      /* A lost or denied executor must not suppress independent Git evidence. */
    }
  }
  const matches = links.receipts.filter(
    (r) =>
      r.uid === s.metadata.uid &&
      r.name === s.metadata.name &&
      r.generation === s.metadata.generation,
  );
  if (!g || matches.length !== 1) return out;
  const { revision, review, sync } = matches[0];
  if (!['github', 'gitlab'].includes(g.provider ?? 'github')) return out;
  const root = 'https://' + (g.host ?? 'github.com') + '/' + g.owner + '/' + g.repository;
  const gl = g.provider === 'gitlab';
  const directory = manifestRoot + '/' + c.scope.cluster + '/' + s.metadata.namespace;
  try {
    const scm = await repo({ ...c.scope, root: manifestRoot });
    if (!scm.manifest) return out;
    const raw = await scm.manifest(s.metadata.name, revision);
    requireThat(Buffer.byteLength(raw) <= 32768);
    const doc = parseDocument(raw, {
      uniqueKeys: true,
      resolveKnownTags: false,
      customTags: [],
      merge: false,
    });
    requireThat(!doc.errors.length && !doc.warnings.length);
    const file = doc.toJS({ maxAliasCount: 0 });
    checkKeys(file);
    const parsed = stackReader(c.scope.deployment.version).parse({
      ...file,
      metadata: { ...file.metadata, uid: 'git', generation: 1, resourceVersion: 'git' },
    });
    requireThat(
      parsed.metadata.name === s.metadata.name &&
        parsed.metadata.namespace === s.metadata.namespace &&
        isDeepStrictEqual(file.spec, rawSpec),
    );
    // Deny attribution if even one label or annotation in the reviewed manifest is missing.
    for (const k of ['labels', 'annotations'] as const)
      for (const [key, value] of Object.entries(parsed.metadata[k] ?? {}))
        requireThat(s.metadata[k]?.[key] === value);
    out.commit = root + (gl ? '/-/commit/' : '/commit/') + revision;
    out.revision = revision;
    if (review && scm.verify)
      try {
        if (await scm.verify(review, revision)) {
          out.proposal = root + (gl ? '/-/merge_requests/' : '/pull/') + review.number;
          out.task = '/create/tasks/' + review.task;
        }
      } catch {
        /* The review may have been withdrawn or access revoked. */
      }
    if (sync && links.gitops)
      try {
        const app = application.parse(
          await c.call(
            '/apis/argoproj.io/v1alpha1/namespaces/' +
              sync.namespace +
              '/applications/' +
              sync.application,
          ),
        );
        requireThat(
          app.metadata.namespace === sync.namespace &&
            app.metadata.name === sync.application &&
            app.spec.destination.namespace === s.metadata.namespace &&
            app.spec.source.repoURL === root &&
            app.spec.source.path === directory &&
            app.status.sync.revision === revision &&
            app.status.resources.filter(
              (r) =>
                r.kind === 'IaCStack' &&
                r.group === 'iacstack.io' &&
                r.namespace === s.metadata.namespace &&
                r.name === s.metadata.name &&
                r.status === 'Synced',
            ).length === 1,
        );
        out.application = links.gitops + '/applications/' + sync.namespace + '/' + sync.application;
      } catch {
        /* No verified synchronization. */
      }
    if (g.registry) {
      const labels = parsed.metadata.labels;
      const r = ref.parse({
        kind: labels?.['portal.iacstack.io/catalog-kind'],
        id: labels?.['portal.iacstack.io/catalog-id'],
        version: labels?.['portal.iacstack.io/catalog-version'],
        digest: parsed.metadata.annotations?.['portal.iacstack.io/catalog-digest'],
      });
      const resolved = await reopen(c, r, scm);
      const service = label.parse(s.spec.inputs.service);
      const o =
        resolved.def.kind === 'Offering'
          ? s.metadata.name === service
            ? resolved.def
            : undefined
          : resolved.def.stacks
              .filter((n) => service + '-' + n.name === s.metadata.name)
              .map((n) =>
                resolved.modules.get('Offering/' + n.offering.id + '/' + n.offering.version),
              )[0];
      requireThat(
        o &&
          s.spec.workflowRef?.name === o.source.workflow &&
          s.spec.sourceRef.repository === g.module &&
          s.spec.sourceRef.path === o.source.path &&
          s.spec.sourceRef.version === o.source.revision,
      );
      out.lifecycle = { id: r.id, ...lifecycle(c, r) };
    }
  } catch {
    /* Never derive a link or version solely from a Stack annotation. */
  }
  return out;
}
