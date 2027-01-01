import { operationalStatus } from './operationalStatus';
import { z } from 'zod';
import { fingerprint } from './flow';
import { client, authorized, can, permit, resources, type Client } from './access';
import { apiVersion, Failure, hash, id, requireThat } from './contract';
import type { Session } from './libraries';
import { sha256 } from './offering';
import { platformCapabilities, observeComposition, previewComposition } from './platform';
import { childBinding, selectiveImpact } from './platformEvidence';
import { discoverLab } from './platformLab';
import type { Evidence } from './proposals';
import { labGrant, type RequestStore } from './requestStore';
import { reviewLinks, type Repository } from './scm';
import { application } from './trace';

type RecordSet = Awaited<ReturnType<RequestStore['lookup']>>;
type Node = RecordSet['nodes'][number];
type Row = RecordSet['row'];
const positive = z.number().int().positive().safe();
const publication = z.object({
  schema: z.literal('iacstack.io/outputs/v2'),
  producerUID: id,
  generation: positive,
  sequence: positive,
  revision: id,
  eventDigest: id,
  freshness: z.literal('Fresh'),
});
async function gitReceipt(
  c: Client,
  row: Row,
  node: Node,
  proof: Evidence,
  revision: string,
  repo: Repository,
) {
  const { links, catalog, namespace, cluster } = c.scope;
  permit(c.grant.provenance && links?.gitops && catalog);
  const matches = links.receipts.filter(
    (r) =>
      r.name === node.name &&
      r.revision === revision &&
      r.review?.task === row.task &&
      r.review.head === proof.head &&
      r.review.number === proof.number,
  );
  requireThat(matches.length === 1);
  const { sync, review, uid, generation } = matches[0];
  permit(sync && review);
  const scm = await repo({ ...c.scope, root: 'infra' });
  permit(scm.verify && scm.manifest && (await scm.verify(review, revision)));
  requireThat(sha256(await scm.manifest(node.name, revision)) === node.digest);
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
      app.spec.destination.namespace === namespace &&
      app.spec.source.repoURL === reviewLinks(catalog).repository &&
      app.spec.source.path === ['infra', cluster, namespace].join('/') &&
      app.status.sync.revision === revision &&
      app.status.resources.filter(
        (r) =>
          r.group === 'iacstack.io' &&
          r.kind === 'IaCStackComposition' &&
          r.namespace === namespace &&
          r.name === node.name &&
          r.status === 'Synced',
      ).length === 1,
  );
  return { uid, generation };
}

export async function compositionProgress(
  p: Session,
  tenant: string,
  row: Row,
  node: Node,
  repo: Repository,
  connect = client,
  proof?: Evidence,
  revision?: string,
  admittedSpec?: string,
) {
  const a = p.access.find(
    (x) => x.scope.platformLab && x.allowed('observeIntent') && labGrant(x).id === row.boundary,
  );
  permit(a);
  const { c, lab, entries, caps, enabled } = await discoverLab(a, connect);
  const read091 = lab.profile === 'lab-091-read';
  const { cluster, namespace } = a.scope,
    grant = labGrant(a);
  const entry = entries.find(
    (e) =>
      'Composition/' + e.name === row.item && e.digest === row.digest && e.version === row.version,
  );
  const pin = lab.pins.find(
    (t) => t.name === entry?.name && t.version === row.version && t.digest === row.digest,
  );
  permit(entry && pin && hash([lab.configRevision, pin, entry]) === row.source);
  const receipt = proof && revision ? await gitReceipt(c, row, node, proof, revision, repo) : node;
  const { uid, generation } = receipt;
  permit(
    uid && generation === 1 && (await authorized(c, 'get', 'iacstackcompositions', node.name)),
  );
  const raw = await c.call(c.base + 'iacstackcompositions/' + node.name);
  const parent = z
    .object({
      apiVersion: z.literal(apiVersion),
      kind: z.literal('IaCStackComposition'),
      metadata: z.object({
        uid: z.literal(uid),
        generation: z.literal(generation),
        name: z.literal(node.name),
        namespace: z.literal(namespace),
        deletionTimestamp: z.never().optional(),
      }),
      spec: z
        .object({ templateRef: z.unknown(), parameters: z.unknown(), suspend: z.literal(false) })
        .strict(),
      status: z
        .object({
          phase: id,
          observedGeneration: positive,
          reason: id.optional(),
          renderDigest: id.optional(),
        })
        .optional(),
    })
    .parse(raw);
  if (admittedSpec) requireThat(fingerprint(parent.spec) === admittedSpec);
  // Reconstruct only the admitted public document. The journal stores its hash, never the parameters.
  const preview = previewComposition(
    {
      tenant,
      user: p.user,
      cluster,
      namespace,
      grant: grant.grant,
      groupUid: grant.groupUid,
      policy: row.boundary,
      configRevision: lab.configRevision,
      pin,
      delivery: lab.direct
        ? {
            mode: 'kubernetesIntent',
            exclusive: true,
            admissionVerified: true,
            expires: lab.expires,
          }
        : {
            mode: 'git',
            repository: hash(c.scope.catalog),
            base: z.string().parse(row.base),
            root: 'infra',
          },
    },
    caps,
    { schema: 'iacstack.io/catalog/v1', configRevision: lab.configRevision, entries },
    {
      model: 'composition',
      name: node.name,
      templateRef: parent.spec.templateRef,
      parameters: parent.spec.parameters,
    },
    Date.now(),
    read091,
  );
  requireThat(sha256(preview.content) === node.digest);
  const s = parent.status;
  const pending = {
    complete: false,
    phase: 'Unknown',
    children: [],
    specDigest: preview.specDigest,
    observedAt: undefined,
  };
  if (s?.observedGeneration !== generation) return pending;
  if (s.phase === 'Blocked' || !s.renderDigest)
    return { ...pending, phase: s.phase === 'Ready' ? 'Unknown' : s.phase, reason: s.reason };
  const observation = observeComposition(preview, { uid, generation }, raw);
  const load = async (child: (typeof observation.children)[number]) => {
    const { name, id: childID } = child;
    requireThat(child.uid && child.generation, 503, 'Unavailable');
    // An inconclusive self review must block the GET without claiming a denial.
    const review = await can(c, 'get', resources.stack, name);
    requireThat(!review.evaluationError, 503, 'Unavailable');
    permit(review.allowed && !review.denied);
    const ref = { name, namespace, uid: child.uid, generation: child.generation };
    const stack = await c.call(c.base + resources.stack + '/' + name);
    childBinding(stack, ref, {
      namespace,
      name: node.name,
      uid,
      childID,
      templateCommit: pin.commit,
      templateVersion: pin.version,
      templateDigest: pin.digest,
      renderDigest: s.renderDigest,
    });
    const { status } = z
      .object({
        apiVersion: z.literal(apiVersion),
        status: z
          .object({
            observedGeneration: positive.optional(),
            outputContractV2: z.unknown().optional(),
            conditions: z
              .array(z.object({ type: id, status: id, observedGeneration: positive.optional() }))
              .optional(),
          })
          .optional(),
      })
      .parse(stack);
    const auth = {
      ref,
      capabilities: caps,
      read091,
      configRevision: lab.configRevision,
      allows: a.allowed,
    };
    const operational = read091 ? operationalStatus(stack) : undefined;
    const ready =
      (!operational || ('status' in operational && operational.status === 'Ready')) &&
      status?.observedGeneration === ref.generation &&
      status.conditions?.some(
        (v) => v.type === 'Ready' && v.status === 'True' && v.observedGeneration === ref.generation,
      );
    const stale =
      (child.observedGeneration !== undefined && child.observedGeneration !== ref.generation) ||
      (status?.observedGeneration !== undefined && status.observedGeneration !== ref.generation);
    return { auth, stack, child, ref, ready, stale, operational, event: status?.outputContractV2 };
  };
  const loaded: Awaited<ReturnType<typeof load>>[] = [];
  // One bounded diagnostic for the parent, independent of child order. Never
  // return failed names, counts, upstream messages or the failed dependency edge.
  const failures = new Set<number>();
  for (const child of observation.children) {
    try {
      loaded.push(await load(child));
    } catch (error) {
      failures.add(error instanceof Failure ? error.status : 503);
    }
  }
  const partial = loaded.length !== entry.childIDs.length;
  const reason = failures.has(403)
    ? 'clusterDenied'
    : failures.has(409) || loaded.some((x) => x.stale)
      ? 'observationConflict'
      : partial
        ? 'unavailable'
        : undefined;
  const historyReason = a.allowed('requests.readAttempts') ? 'attemptsDisabled' : 'attemptsDenied';
  const children = loaded.map(({ auth, stack, child, stale, operational }) => {
    const impacts =
      enabled.impact && a.allowed('requests.readImpact')
        ? (entry.dependencies?.[child.id] ?? []).flatMap((key) => {
            const source = loaded.find((x) => x.child.id === key);
            if (!source) return [];
            try {
              if (!source.event)
                return { source: key, ...selectiveImpact(auth, stack, { ref: source.ref }) };
              const event = publication.parse(source.event);
              requireThat(
                event.producerUID === source.ref.uid &&
                  event.generation === source.ref.generation &&
                  event.sequence === source.child.sequence,
              );
              return {
                source: key,
                ...selectiveImpact(auth, stack, { ref: source.ref, ...event }),
              };
            } catch {
              return { source: key, assessment: 'Unknown' };
            }
          })
        : undefined;
    return {
      id: child.id,
      name: child.name,
      ...(operational ? { operational: stale ? { evidence: 'Stale' } : operational } : {}),
      phase: stale
        ? 'Stale'
        : operational &&
            (operational.evidence !== 'Current' ||
              (child.phase === 'DriftDetected' && operational.drift !== 'Detected') ||
              (child.phase === 'Ready' && operational.status !== 'Ready'))
          ? 'Unknown'
          : child.phase,
      observedAt: child.observedAt,
      impacts,
    };
  });
  requireThat(
    platformCapabilities(caps, lab.configRevision, Date.now(), read091).composition &&
      Date.parse(lab.expires) > Date.now(),
  );
  const complete =
    observation.complete && loaded.length === entry.childIDs.length && loaded.every((x) => x.ready);
  const times = children.flatMap((x) => (x.observedAt ? [x.observedAt] : []));
  return {
    complete,
    phase:
      (!complete && observation.phase === 'Ready') ||
      (read091 &&
        observation.phase === 'DriftDetected' &&
        (partial || !children.some((child) => child.phase === 'DriftDetected')))
        ? 'Unknown'
        : observation.phase,
    partial,
    reason,
    historyReason: children.length ? historyReason : undefined,
    children,
    specDigest: preview.specDigest,
    templateCommit: pin.commit,
    observedAt: times.length === entry.childIDs.length ? times.sort()[0] : undefined,
  };
}
