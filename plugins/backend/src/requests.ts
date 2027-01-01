import { installation, observeOrdinary, ordinaryReview } from './ordinary090';
import {
  fingerprint,
  authorizeFlow,
  executable,
  flowBinding,
  mappedValues,
  flowRecord,
  flowReceipt,
  readCompletion,
  validatedLink,
  type FlowClient,
} from './flow';
import { isComposition, labAccess, labDestination, prepareLab, receiveLab } from './platformLab';
import { compositionProgress } from './platformRead';
import { supportsNativeBindings } from './versions';
import { z } from 'zod';
import { parse } from 'yaml';
import { isDeepStrictEqual as equal } from 'node:util';
import { summary, apiVersion, digest, dns, Failure, hash, metadata, requireThat } from './contract';
import { can, authorized, client, permit, resources, runtime, type Client } from './access';
import { libraryPreview } from './catalog';
import { checkedJson, ref, slug } from './offering';
import { authorizationKey, selectLibrary, targetOf, type Session } from './libraries';
import { envelope, boundary, type RequestStore } from './requestStore';
import { delivery, evidence } from './proposals';
import { readStack } from './commands';
import { projection } from './projection';
import { reviewLinks, type Repository } from './scm';

const selection = z.object({
  mode: z.literal('consume'),
  catalog: slug,
  destination: slug.optional(),
  ref,
});
export function tracked(p: Session, raw: unknown) {
  if (isComposition(raw)) {
    const x = z.object({ cluster: z.string(), namespace: z.string() }).parse(raw);
    labAccess(p, x.cluster, x.namespace);
    return true;
  }
  const x = selection.safeParse(raw);
  return x.success && !!selectLibrary(p, x.data.catalog).grant.history;
}
async function prepare(p: Session, raw: unknown, repo: Repository) {
  const request = selection.parse(raw),
    a = selectLibrary(p, request.catalog),
    target = targetOf(a, request.destination);
  permit(a.grant.history?.own && p.verbs?.has('requests.readOwn'));
  const preview = await libraryPreview(p, raw, repo);
  permit('stamp' in preview);
  const identity = p.access.find(
    (x) =>
      (!x.group || x.group === a.grant.subject) &&
      x.scope.cluster === target.scope.cluster &&
      x.scope.namespace === target.scope.namespace,
  );
  const entry = envelope(
    a,
    target.key,
    request.ref,
    preview.stamp,
    hash([
      a.config,
      a.grant,
      target,
      apiVersion,
      identity?.scope.api,
      identity?.grant.identity,
      identity?.scope.deployment,
    ]),
  );
  return { entry, preview, target, identity };
}
async function prepared(store: RequestStore, p: Session, raw: unknown, repo: Repository) {
  if (isComposition(raw))
    return {
      ...(await prepareLab(p, raw, repo, store.config.tenant)),
      flow: undefined,
      observation: undefined,
    };
  const q = await prepare(p, raw, repo);
  let observation: string | undefined;
  const flow = q.target.flow;
  if (flow) {
    const policy = authorizeFlow(
      store.config.flowPolicies,
      q.entry.catalog,
      q.entry.destination,
      flow,
    );
    const scope = q.identity?.scope,
      lab = scope?.ordinaryStackLab;
    if (
      scope &&
      lab &&
      !q.target.runtime &&
      lab.catalog === q.entry.catalog &&
      lab.destination === q.entry.destination
    ) {
      observation = installation(scope, store.config.tenant, q.entry.catalog, q.entry.destination);
    }
    q.entry.source = hash([q.entry.source, policy, ...(observation ? [observation] : [])]);
  }
  return { ...q, flow, observation };
}
export async function confirm(
  store: RequestStore,
  p: Session,
  raw: unknown,
  repo: Repository,
  client?: FlowClient,
) {
  const { entry, preview, flow, target } = await prepared(store, p, raw, repo);
  if (flow) {
    permit(client);
    await executable(client, flow);
    mappedValues(
      flow,
      '00000000-0000-4000-8000-000000000000',
      z.object({ service: slug }).parse(raw).service,
      preview.files,
      target.scope,
    );
  }
  return {
    ...preview,
    confirmation: await store.issue(entry),
    delivery: entry.mode,
    owner: entry.owner,
  };
}
const registration = z
  .object({
    confirmation: z.uuid(),
    payload: z.string().max(49152),
    stamp: digest,
  })
  .strict();
export async function registerRequest(
  store: RequestStore,
  p: Session,
  repo: Repository,
  input: unknown,
  server?: { client: FlowClient; refresh: () => Promise<Session> },
) {
  const { confirmation: id, stamp, payload } = registration.parse(input);
  const raw = checkedJson(payload);
  const { entry, preview, target, flow, observation } = await prepared(store, p, raw, repo);
  requireThat(entry.stamp === stamp);
  const { cluster, namespace, catalog } = target.scope;
  let binding, values: Record<string, unknown> | undefined;
  if (flow) {
    permit(server);
    values = mappedValues(
      flow,
      id,
      z.object({ service: slug }).parse(raw).service,
      preview.files,
      target.scope,
    );
    binding = flowBinding(flow, await executable(server.client, flow), values);
    if (observation) binding.observation = observation;
  }
  const destination = flow ?? catalog;
  const dispatchAllowed = await store.register(
    entry,
    id,
    preview.files,
    entry.catalog.startsWith('controller:')
      ? hash([cluster, namespace, 'IaCStackComposition'])
      : hash([cluster, namespace]),
    destination
      ? hash([destination.host, destination.owner, destination.repository, destination.branch])
      : undefined,
    flow ? undefined : preview.revision,
    binding,
  );
  if (flow) {
    permit(server && binding && values);
    if (dispatchAllowed) {
      // Only this transaction winner can send. Revalidate all dependencies
      // after reservation. A refusal is safe only before crossing the fence.
      try {
        requireThat((await executable(server.client, flow)) === binding.executable);
        const current = await prepared(store, await server.refresh(), raw, repo);
        requireThat(equal(current.entry, entry) && equal(current.preview.files, preview.files));
        requireThat(
          authorizationKey(p) === authorizationKey(await server.refresh()),
          403,
          'Forbidden',
        );
        authorizeFlow(store.config.flowPolicies, entry.catalog, entry.destination, flow);
      } catch {
        await store.closeUndispatched(id, hash([id, stamp, 'flowPreflight']));
        return { id, dispatchAllowed: false, dispatchOwner: 'server', state: 'refused' };
      }
      await store.claimFlow(id, entry);
      try {
        const task = z
          .object({ id: taskId })
          .parse(
            await server.client.dispatch({ templateRef: flow.publishing.templateRef, values }),
          );
        await store.identifyFlow(id, task.id);
      } catch {
        // The host may already have acted. Retain all claims for reconciliation.
      }
    }
    const { row } = await store.lookup(await server.refresh(), id);
    return { id, dispatchAllowed: false, dispatchOwner: 'server', state: row.status };
  }
  const { row } = await store.lookup(p, id);
  return { id, state: row.status, dispatchAllowed };
}

const taskId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export async function associateTask(
  store: RequestStore,
  p: Session,
  repo: Repository,
  id: string,
  input: unknown,
  read: (task: string) => Promise<unknown>,
) {
  const { task } = z.object({ task: taskId }).strict().parse(input);
  const { row } = await store.lookup(p, id);
  permit(!row.flow && p.user === row.actor);
  const action = row.mode === 'git' ? 'golden' : 'intent';
  const { spec } = z
    .object({
      id: z.literal(task),
      spec: z.object({
        user: z.object({ ref: z.literal(p.user) }),
        templateInfo: z.object({ entityRef: z.literal('template:default/iacstack-' + action) }),
        steps: z.tuple([
          z.object({ id: z.literal('propose'), action: z.literal('iacstack:' + action) }),
        ]),
        parameters: registration,
      }),
    })
    .parse(await read(task));
  permit(spec.parameters.confirmation === id && spec.parameters.stamp === row.stamp);
  const { entry } = await prepared(store, p, checkedJson(spec.parameters.payload), repo);
  requireThat(entry.stamp === row.stamp);
  await store.bind(entry, id, task, false);
  return { id };
}

const body = z
  .object({
    task: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    op: z.enum(['reserve', 'finish', 'create']),
    payload: z.string().max(49152),
    stamp: digest,
    confirmation: z.uuid(),
    receipt: z.string().max(8192).optional(),
  })
  .strict();
type Prepared = Awaited<ReturnType<typeof prepare>>;
async function creator({ target, identity }: Prepared, connect: typeof client) {
  const d = identity?.scope.deployment.native,
    t = target.runtime;
  permit(
    identity &&
      identity.allowed('submitIntent') &&
      d &&
      t &&
      d.bundle === t.bundle &&
      d.controllerSHA256 === t.controller &&
      d.runnerSHA256 === t.runner &&
      d.crdsSHA256 === t.crds,
  );
  const c = await connect(identity);
  permit(
    supportsNativeBindings(t.version) &&
      (await runtime(c)) === t.version &&
      (await authorized(c, 'create', resources.stack)),
  );
  // The admission attestation covers the complete role. Refuse known conflicting rights too.
  const denied = await Promise.all([
    can(c, 'patch', resources.stack),
    can(c, 'update', resources.stack),
    can(c, 'delete', resources.stack),
    can(c, 'create', resources.approval),
    can(c, 'create', resources.run),
  ]);
  permit(denied.every((r) => !r.allowed && !r.evaluationError));
  return c;
}
// The 0.8.5 and 0.8.7 CRDs default both flags on CREATE. Keep every other field exact.
function admittedSpec(expected: Record<string, unknown>, actual: unknown, version?: string) {
  if (equal(expected, actual)) return true;
  if (!supportsNativeBindings(version)) return false;
  const flags = z
    .object({
      suspend: z.literal(false).optional(),
      lifecycle: z.object({ destroy: z.literal(false).optional() }),
    })
    .safeParse(actual);
  if (!flags.success || !expected.lifecycle || typeof expected.lifecycle !== 'object') return false;
  return equal(
    {
      ...(flags.data.suspend === false ? { suspend: false } : {}),
      ...expected,
      lifecycle: {
        ...(flags.data.lifecycle.destroy === false ? { destroy: false } : {}),
        ...expected.lifecycle,
      },
    },
    actual,
  );
}
async function vacant(c: Client, name: string) {
  permit(await authorized(c, 'get', resources.stack, name));
  try {
    await c.call(c.base + resources.stack + '/' + name);
  } catch (e) {
    if (e instanceof Failure && e.status === 404) return;
    throw e;
  }
  throw new Failure(409, 'Conflict');
}
function ordered(q: Prepared) {
  const pending = q.preview.files.map((f) => {
    const doc = parse(f.content);
    permit(
      doc.apiVersion === apiVersion &&
        doc.kind === 'IaCStack' &&
        doc.metadata.namespace === q.target.scope.namespace &&
        dns.parse(doc.metadata.name) === f.name &&
        !doc.status &&
        doc.spec.workflowRef?.name &&
        doc.spec.reconciliation,
    );
    return doc;
  });
  const names = new Set<string>();
  return q.preview.files.map(() => {
    const i = pending.findIndex(
      (doc) =>
        !doc.spec.dependsOn || doc.spec.dependsOn.every((d: { name: string }) => names.has(d.name)),
    );
    permit(i >= 0);
    const [doc] = pending.splice(i, 1);
    permit(!names.has(doc.metadata.name));
    names.add(doc.metadata.name);
    return doc;
  });
}
export async function receive(
  store: RequestStore,
  refresh: () => Promise<Session>,
  repo: Repository,
  input: unknown,
  taskRead: (id: string) => Promise<unknown>,
  connect = client,
) {
  const b = body.parse(input),
    id = b.confirmation,
    direct = b.op === 'create',
    action = direct ? 'intent' : 'golden';
  const current = async () => {
    const p = await refresh();
    z.object({
      id: z.literal(b.task),
      status: z.literal('processing'),
      spec: z.object({
        user: z.object({ ref: z.literal(p.user) }),
        templateInfo: z.object({ entityRef: z.literal('template:default/iacstack-' + action) }),
        steps: z.tuple([
          z.object({ id: z.literal('propose'), action: z.literal('iacstack:' + action) }),
        ]),
        parameters: z
          .object({
            payload: z.literal(b.payload),
            stamp: z.literal(b.stamp),
            confirmation: z.literal(id),
          })
          .strict(),
      }),
    }).parse(await taskRead(b.task));
    return p;
  };
  const p = await current(),
    raw = checkedJson(b.payload);
  if (isComposition(raw) && b.op !== 'finish')
    return receiveLab(store, current, raw, repo, b, connect);
  if (b.op === 'finish') {
    const { row, nodes } = await store.lookup(p, id);
    permit(
      !row.flow &&
        row.actor === p.user &&
        row.task === b.task &&
        row.stamp === b.stamp &&
        row.mode === 'git',
    );
    const resolveScope = () => {
      if (row.catalog.startsWith('controller:')) {
        permit(isComposition(raw));
        return labDestination(p, row.boundary);
      }
      const r = selection.parse(raw),
        a = selectLibrary(p, r.catalog),
        t = targetOf(a, r.destination);
      permit(boundary(a, t.key) === row.boundary);
      return t.scope;
    };
    const scope = resolveScope();
    const proof = evidence.parse(
      z.object({ proof: z.unknown() }).parse(checkedJson(b.receipt ?? '')).proof,
    );
    const paths = nodes.map((n) =>
      [scope.root, scope.cluster, scope.namespace, n.name + '.yaml'].join('/'),
    );
    permit(
      proof.branch === 'iacstack/' + hash([...paths].sort()).slice(0, 32) &&
        proof.files.length === nodes.length &&
        nodes.every((n, i) =>
          proof.files.some((f) => f.path === paths[i] && f.digest === n.digest),
        ),
    );
    if (proof.receipt)
      permit(
        proof.receipt.task === row.task &&
          proof.receipt.request === id &&
          proof.receipt.base === row.base,
      );
    const api = await repo(scope);
    permit(api.observe && (!api.find || proof.receipt));
    const result = await api.observe(
      proof.number,
      proof.branch,
      proof.files,
      proof.head,
      proof.receipt,
    );
    requireThat(result.proof.createdAt === proof.createdAt);
    const repoConfig = scope.catalog;
    const recipe =
      repoConfig && (repoConfig.provider === 'github' || repoConfig.provider === 'gitlab')
        ? flowReceipt.parse({
            kind: repoConfig.provider === 'gitlab' ? 'MR' : 'PR',
            task: row.task,
            at: proof.createdAt,
            number: proof.number,
            url:
              result.observation.url === reviewLinks(repoConfig).review + proof.number
                ? result.observation.url
                : undefined,
          })
        : undefined;
    await store.record(id, 'proposed', { expected: 'uncertain', proof, recipe });
    return { id };
  }
  const q = await prepare(p, raw, repo),
    { entry } = q;
  requireThat(entry.stamp === b.stamp && direct === (entry.mode === 'kubernetesIntent'));
  permit(!q.target.flow);
  const docs = direct ? ordered(q) : [];
  if (!(await store.bind(entry, id, b.task, true))) return { id, replay: true };
  // A crash after this fence must never permit a second submission.
  await store.record(id, 'uncertain', { expected: 'received' });
  if (!direct) return { id, replay: false };
  let count = 0,
    started: string | undefined;
  try {
    const first = await creator(q, connect);
    for (const doc of docs) await vacant(first, doc.metadata.name);
    for (const doc of docs) {
      const name = doc.metadata.name,
        next = await prepare(await current(), raw, repo);
      requireThat(equal(entry, next.entry) && store.config.writesEnabled);
      const c = await creator(next, connect);
      await vacant(c, name);
      permit(
        next.target.policy &&
          Date.parse(next.target.policy.expires) > Date.now() &&
          !next.identity?.scope.catalog,
      );
      await store.record(id, 'uncertain', { name, expected: 'unsent' });
      started = name;
      const response = z
        .object({
          apiVersion: z.literal(apiVersion),
          kind: z.literal('IaCStack'),
          metadata,
          spec: z.unknown(),
        })
        .parse(await c.call(c.base + resources.stack, 'POST', doc));
      const m = response.metadata;
      requireThat(
        m.name === name &&
          m.namespace === doc.metadata.namespace &&
          !m.deletionTimestamp &&
          m.generation === 1 &&
          admittedSpec(doc.spec, response.spec, next.target.runtime?.version) &&
          equal(doc.metadata.annotations, m.annotations) &&
          equal(doc.metadata.labels, m.labels),
      );
      await store.record(id, 'accepted', {
        name,
        expected: 'uncertain',
        uid: m.uid,
        generation: m.generation,
      });
      started = undefined;
      count++;
    }
  } catch (e) {
    const refused =
      !started ||
      (e instanceof Failure && [403, 409, 422].includes(e.status) && e.code !== 'Stale');
    if (started && refused)
      await store.record(id, 'refused', { name: started, expected: 'uncertain' });
    await store.record(id, count ? 'partial' : refused ? 'refused' : 'uncertain', {
      expected: 'uncertain',
      terminal: !count && refused,
    });
    return { id, stopped: true };
  }
  await store.record(id, 'accepted', { expected: 'uncertain' });
  return { id };
}
export async function requestDetail(
  store: RequestStore,
  p: Session,
  id: string,
  repo: Repository,
  connect = client,
  child?: string,
  readTask?: (task: string) => Promise<unknown>,
  flowClient?: FlowClient,
) {
  const initial = await store.lookup(p, id);
  let row = initial.row;
  const all = initial.nodes;
  const observations = store.observations();
  const facts = observations?.filter(
    (x) => x.request === id && x.destination === row.destination && x.stamp === row.stamp,
  );
  const fact = facts?.length === 1 ? facts[0] : undefined;
  const flow = row.flow ? flowRecord.parse(JSON.parse(row.flow)) : undefined;
  let pending = false;
  // A journal grant permits a receipt, not access to the underlying task.
  // Link a live task only when this very read verified its caller and inputs.
  let liveTask: string | undefined;
  if (
    flow &&
    !row.flowReceipt &&
    flowClient &&
    row.actor === p.user &&
    !['registered', 'refused', 'flowCompleted'].includes(row.status)
  ) {
    try {
      const recovery = row.task === 'pending:' + id && fact?.task;
      const task = taskId.parse(recovery || row.task);
      const result = await readCompletion(flowClient, flow, task, row.actor);
      if (result.status === 'queued' || result.status === 'flowFailed') liveTask = task;
      if (recovery) {
        await store.identifyFlow(id, task);
        row = (await store.lookup(p, id)).row;
      }
      if (result.status !== 'queued' || row.status === 'uncertain')
        await store.progressFlow(row, result.status, result.receipt);
    } catch {
      pending = true;
      if (row.status === 'queued') await store.progressFlow(row, 'uncertain');
    }
    row = (await store.lookup(p, id)).row;
  }
  const receipt = row.flowReceipt ? flowReceipt.parse(JSON.parse(row.flowReceipt)) : undefined;
  if (receipt) permit(flow && receipt.task === row.task && flow.result.kind === receipt.kind);
  const handle = (name: string) => hash([store.config.tenant, p.user, id, row.boundary, name]);
  const nodes = all.filter((n) => !child || handle(n.name) === child);
  requireThat(nodes.length, 404, 'NotFound');
  const lab = row.catalog.startsWith('controller:');
  const resolveScope = () => {
    if (lab) return { scope: labDestination(p, row.boundary), runtime: undefined };
    const a = (p.historyLibraries ?? p.libraries)?.find(
      (g) =>
        g.config.id === row.catalog &&
        g.grant.destinations.includes(row.destination) &&
        boundary(g, row.destination) === row.boundary,
    );
    permit(a);
    return targetOf(a, row.destination);
  };
  const { scope, runtime: profile } = resolveScope();
  const ordinary = flow?.observation;
  let composition: Awaited<ReturnType<typeof compositionProgress>> | undefined;
  async function readParent(proof?: ReturnType<typeof evidence.parse>, revision?: string) {
    try {
      composition = await compositionProgress(
        p,
        store.config.tenant,
        row,
        nodes[0],
        repo,
        connect,
        proof,
        revision,
      );
      if ('templateCommit' in composition) reason ??= composition.reason;
      Object.assign(items[0], {
        state: composition.complete ? 'Verified' : 'unknown',
        observedAt: composition.observedAt,
        ...(proof
          ? { sync: 'Synced' }
          : 'templateCommit' in composition
            ? { status: 'accepted' }
            : {}),
      });
    } catch (e) {
      reason = e instanceof Failure && e.status === 403 ? 'clusterDenied' : 'unavailable';
    }
  }
  const items = nodes.map((n) => ({
    name: n.name,
    handle: handle(n.name),
    dependencies: JSON.parse(n.dependencies),
    status: row.mode === 'git' ? row.status : n.status,
    state: 'unknown',
    reason: undefined as string | undefined,
    observedAt: undefined as string | undefined,
  }));
  const trusted = fact && (!fact.task || fact.task === row.task) ? fact : undefined;
  const recent = (at: string) =>
    Date.parse(at) <= Date.now() && Date.parse(at) >= Date.now() - 300000;
  const signal = trusted?.review;
  const reportedNumber =
    receipt?.number ?? (receipt?.url ? Number(receipt.url.split('/').at(-1)) : undefined);
  const verified = row.proof ? evidence.safeParse(JSON.parse(row.proof)).data : undefined;
  const gitProof =
    ordinary && trusted && signal && recent(signal.at)
      ? ordinaryReview(
          trusted,
          row,
          flow,
          reportedNumber,
          all.map((n) => ({
            path: [scope.root, scope.cluster, scope.namespace, n.name + '.yaml'].join('/'),
            digest: n.digest,
          })),
        )
      : undefined;
  const conflict = gitProof === 'conflict';
  const review =
    (!ordinary || gitProof === 'verified') &&
    (flow || (verified && verified.head === signal?.head && verified.number === signal?.number)) &&
    signal &&
    trusted.task === row.task &&
    recent(signal.at) &&
    (!reportedNumber || signal.number === reportedNumber)
      ? signal
      : undefined;
  const approval = review?.approvedHead === review?.head ? review?.approval : undefined;
  let proposal:
    { kind: 'PR' | 'MR'; url?: string; at: string; source: 'flow' | 'recipe' } | undefined;
  if (flow && receipt)
    proposal = {
      kind: receipt.kind,
      url: validatedLink(flow, receipt.url, receipt.number),
      at: receipt.at,
      source: 'flow',
    };
  // A later outage cannot revoke a verified creation fact. Never reconstruct
  // a historical link under a different provider or from an unverified URL.
  if (!flow && row.recipeReceipt && row.proof && row.status === 'proposed') {
    const saved = flowReceipt.parse(JSON.parse(row.recipeReceipt));
    const proof = evidence.parse(JSON.parse(row.proof));
    permit(
      saved.task === row.task && saved.number === proof.number && saved.at === proof.createdAt,
    );
    const g = scope.catalog;
    const link =
      g &&
      g.provider === (saved.kind === 'MR' ? 'gitlab' : 'github') &&
      saved.url === reviewLinks(g).review + saved.number
        ? saved.url
        : undefined;
    proposal = { kind: saved.kind, at: saved.at, url: link, source: 'recipe' };
  }
  let git: string | undefined,
    createdAt: string | undefined,
    task: string | undefined,
    url: string | undefined,
    reason: string | undefined,
    gitObservedAt: string | undefined,
    mergedAt: string | undefined,
    commit: string | undefined;
  if (review) gitObservedAt = review.at;
  if (flow) {
    if (!pending && !receipt && liveTask === row.task && row.status !== 'flowCompleted')
      task = liveTask;
    if (review) {
      if (
        review.merge?.head === review.head &&
        Date.parse(review.merge.at) <= Date.parse(review.at)
      ) {
        git = 'merged';
        mergedAt = review.merge.at;
        commit = review.merge.commit;
      }
    }
  }
  if (!flow && row.actor === p.user && readTask && taskId.safeParse(row.task).success) {
    try {
      const data = z
        .object({
          id: z.literal(row.task),
          status: z.string(),
          spec: z.object({
            user: z.object({ ref: z.literal(p.user) }),
            parameters: z.object({ confirmation: z.literal(id), stamp: z.literal(row.stamp) }),
          }),
        })
        .parse(await readTask(row.task));
      task = row.task;
      if (['failed', 'cancelled'].includes(data.status)) reason = 'taskFailed';
    } catch {
      /* A journal grant does not confer task access. */
    }
  }
  if (!flow && row.mode === 'git' && (row.proof || (row.base && row.status === 'uncertain'))) {
    try {
      const api = await repo(scope);
      permit(api.observe);
      const files = all
        .map((n) => ({
          path: [scope.root, scope.cluster, scope.namespace, n.name + '.yaml'].join('/'),
          digest: n.digest,
        }))
        .sort((x, y) => x.path.localeCompare(y.path));
      const branch = 'iacstack/' + hash(files.map((f) => f.path).sort()).slice(0, 32);
      // Recovery is observation-only. A lost response never triggers publication.
      const proof = evidence.parse(
        row.proof
          ? JSON.parse(row.proof)
          : row.base &&
              api.find &&
              (await api.find({ files, branch, base: row.base, task: row.task, request: id })),
      );
      permit(
        proof.branch === branch &&
          proof.files.length === files.length &&
          files.every((f) => proof.files.some((v) => v.path === f.path && v.digest === f.digest)),
      );
      if (!row.proof || proof.receipt)
        permit(
          proof.receipt &&
            proof.receipt.task === row.task &&
            proof.receipt.request === id &&
            proof.receipt.base === row.base,
        );
      const result = await api.observe(
        proof.number,
        proof.branch,
        proof.files,
        proof.head,
        proof.receipt,
      );
      requireThat(result.proof.createdAt === proof.createdAt);
      const o = result.observation;
      createdAt = proof.createdAt;
      git = o.state;
      mergedAt = o.mergedAt;
      commit = o.commit;
      url = o.url;
      gitObservedAt = new Date().toISOString();
      if (
        !row.recipeReceipt &&
        scope.catalog &&
        (scope.catalog.provider === 'github' || scope.catalog.provider === 'gitlab')
      ) {
        proposal = {
          kind: scope.catalog.provider === 'gitlab' ? 'MR' : 'PR',
          at: proof.createdAt,
          source: 'recipe',
          url: o.url === reviewLinks(scope.catalog).review + proof.number ? o.url : undefined,
        };
        url = proposal.url;
      }
      if (proposal) url = proposal.url;
      if (lab && o.state === 'merged' && o.commit) await readParent(proof, o.commit);
      else if (o.state === 'merged' && o.commit) {
        const targets = await delivery(p, row.task, scope, proof, o.commit, o.url, repo, {
          owner: row.owner,
          names: nodes.map((n) => n.name),
          connect,
        });
        for (const item of items) {
          const target = targets.find((t) => t.name === item.name);
          if (target) Object.assign(item, target);
          else item.reason = 'awaitingSync';
        }
      }
    } catch (e) {
      if (!proposal) {
        git = 'unknown';
        reason =
          e instanceof Failure && e.status === 403
            ? 'scmDenied'
            : row.proof
              ? 'unavailable'
              : 'awaitingReceipt';
      }
    }
  }
  if (ordinary)
    for (const item of items)
      item.reason = trusted?.admissions.length ? 'observationConflict' : 'unavailable';
  // Admission is independent of optional Git signals. Only trusted host
  // evidence can tie the journal's exact bytes to the admitted object.
  if (row.mode === 'git' && trusted?.admissions.length && row.status !== 'refused') {
    const matches = p.access.filter(
      (a) =>
        a.scope.cluster === scope.cluster &&
        a.scope.namespace === scope.namespace &&
        (!a.group || a.group === row.owner) &&
        a.grant.provenance &&
        a.allowed('observeIntent'),
    );
    if (ordinary && matches.length !== 1) for (const item of items) item.reason = 'clusterDenied';
    if (matches.length === 1) {
      const access = matches[0];
      for (const [i, n] of nodes.entries()) {
        const claims = trusted.admissions.filter((a) => a.name === n.name);
        if (claims.length !== 1) continue;
        const claim = claims[0];
        if (
          observations?.some(
            (other) =>
              other !== trusted &&
              other.admissions.some((c) => c.cluster === claim.cluster && c.uid === claim.uid),
          ) ||
          claim.cluster !== scope.cluster ||
          claim.namespace !== scope.namespace ||
          claim.digest !== n.digest ||
          claim.kind !== (lab ? 'IaCStackComposition' : 'IaCStack')
        )
          continue;
        try {
          if (lab) {
            if (composition) continue;
            const parent = await compositionProgress(
              p,
              store.config.tenant,
              row,
              { ...n, uid: claim.uid, generation: claim.generation },
              repo,
              connect,
              undefined,
              undefined,
              claim.admittedSpec,
            );
            composition = parent;
            Object.assign(items[i], {
              state: parent.complete ? 'Verified' : 'unknown',
              observedAt: parent.observedAt,
              correlated: true,
            });
          } else if (ordinary) {
            const proof = claim.ordinary;
            requireThat(
              !conflict &&
                !profile &&
                !!proof &&
                proof.source === row.source &&
                proof.path ===
                  [scope.root, scope.cluster, scope.namespace, n.name + '.yaml'].join('/') &&
                (!claim.sync || !recent(claim.sync.at) || claim.sync.revision === proof.revision) &&
                (!commit || commit === proof.revision) &&
                !['registered', 'flowFailed'].includes(row.status) &&
                trusted.task === row.task &&
                taskId.safeParse(row.task).success &&
                observations?.filter((v) => v.request === id).length === 1 &&
                trusted.admissions.filter((v) => v.uid === claim.uid).length === 1 &&
                installation(access.scope, store.config.tenant, row.catalog, row.destination) ===
                  ordinary,
            );
            const view = await observeOrdinary(await connect(access), claim, ordinary);
            requireThat(equal(store.observations(), observations));
            Object.assign(items[i], view, {
              correlated: true,
              reason: undefined,
              observedAt: new Date().toISOString(),
            });
          } else {
            const c = await connect(access);
            const version = await runtime(c);
            permit(
              version &&
                (!profile?.version || profile.version === version) &&
                (await authorized(c, 'get', resources.stack, n.name)),
            );
            const { stack, rawSpec } = await readStack(c, n.name);
            requireThat(
              stack.metadata.uid === claim.uid &&
                stack.metadata.generation === claim.generation &&
                !stack.metadata.deletionTimestamp &&
                fingerprint(rawSpec) === claim.admittedSpec &&
                stack.status.observedGeneration === claim.generation,
            );
            Object.assign(items[i], projection(c, stack, rawSpec), {
              correlated: true,
              reason: undefined,
              observedAt: new Date().toISOString(),
            });
          }
          if (claim.sync && recent(claim.sync.at) && (!commit || commit === claim.sync.revision))
            Object.assign(items[i], { sync: 'Synced', syncAt: claim.sync.at });
        } catch (e) {
          if (ordinary)
            items[i].reason =
              e instanceof Failure && e.status === 403
                ? 'clusterDenied'
                : e instanceof Failure && [404, 503].includes(e.status)
                  ? 'unavailable'
                  : 'observationConflict';
          // Missing or conflicting evidence must not replace an independent receipt.
        }
      }
    }
  }
  if (lab && row.mode === 'kubernetesIntent' && nodes[0].uid) await readParent();
  if (!lab && row.mode === 'kubernetesIntent' && nodes.some((n) => n.uid)) {
    const access = p.access.find(
      (v) =>
        (!v.group || v.group === row.owner) &&
        v.scope.cluster === scope.cluster &&
        v.scope.namespace === scope.namespace &&
        v.allowed('observeIntent'),
    );
    if (!access) reason = 'clusterDenied';
    else
      try {
        const c = await connect(access);
        permit(supportsNativeBindings(profile?.version) && (await runtime(c)) === profile.version);
        for (let start = 0; start < nodes.length; start += 4) {
          await Promise.all(
            nodes.slice(start, start + 4).map(async (n, i) => {
              if (!n.uid) return;
              const item = items[start + i];
              try {
                permit(await authorized(c, 'get', resources.stack, n.name));
                const { stack, rawSpec } = await readStack(c, n.name);
                requireThat(
                  stack.metadata.uid === n.uid && stack.metadata.generation === n.generation,
                );
                const row = summary(stack);
                Object.assign(item, projection(c, stack, rawSpec), {
                  drift: row.current === true ? row.drift : 'Unknown',
                  observedAt: new Date().toISOString(),
                });
              } catch (e) {
                item.reason =
                  e instanceof Failure && e.status === 403 ? 'clusterDenied' : 'unknown';
              }
            }),
          );
        }
      } catch {
        reason = 'unavailable';
      }
  }
  const { item, version, owner, destination, mode, status, created, changed } = row;
  if (flow && !receipt && (pending || row.status === 'uncertain')) reason = 'uncertain';
  if (!reason && !git && ['received', 'uncertain', 'partial'].includes(status))
    reason = 'uncertain';
  const times = items.flatMap((i) => (i.observedAt ? [i.observedAt] : []));
  return {
    id,
    item,
    version,
    owner,
    destination,
    mode,
    status:
      composition && 'templateCommit' in composition && mode === 'kubernetesIntent'
        ? 'accepted'
        : status,
    created,
    changed,
    git,
    createdAt,
    task,
    url,
    reason,
    items,
    ...(composition ? { composition } : {}),
    ...(flow
      ? {
          customerFlow: true,
          ...(row.status === 'flowFailed' ? { reason: 'taskFailed' } : {}),
        }
      : {}),
    ...(approval ? { reviewApproval: approval } : {}),
    ...(proposal ? { proposal } : {}),
    gitObservedAt,
    mergedAt,
    commit,
    // A delivery timestamp cannot establish when a Composition was observed.
    observedAt: composition
      ? composition.observedAt
      : times.length === items.length
        ? times.sort()[0]
        : ordinary
          ? undefined
          : (gitObservedAt ?? changed),
  };
}
