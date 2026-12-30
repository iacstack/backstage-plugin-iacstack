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
import { selectLibrary, targetOf, type Session } from './libraries';
import { envelope, boundary, type RequestStore } from './requestStore';
import { delivery, evidence } from './proposals';
import { readStack } from './commands';
import { projection } from './projection';
import type { Repository } from './scm';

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
function prepared(store: RequestStore, p: Session, raw: unknown, repo: Repository) {
  return isComposition(raw) ? prepareLab(p, raw, repo, store.config.tenant) : prepare(p, raw, repo);
}
export async function confirm(store: RequestStore, p: Session, raw: unknown, repo: Repository) {
  const { entry, preview } = await prepared(store, p, raw, repo);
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
) {
  const { confirmation: id, stamp, payload } = registration.parse(input);
  const { entry, preview, target } = await prepared(store, p, checkedJson(payload), repo);
  requireThat(entry.stamp === stamp);
  const { cluster, namespace, catalog } = target.scope;
  const dispatchAllowed = await store.register(
    entry,
    id,
    preview.files,
    entry.catalog.startsWith('controller:')
      ? hash([cluster, namespace, 'IaCStackComposition'])
      : hash([cluster, namespace]),
    catalog ? hash([catalog.host, catalog.owner, catalog.repository, catalog.branch]) : undefined,
    preview.revision,
  );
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
  permit(p.user === row.actor);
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
      row.actor === p.user && row.task === b.task && row.stamp === b.stamp && row.mode === 'git',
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
    await store.record(id, 'proposed', { expected: 'uncertain', proof });
    return { id };
  }
  const q = await prepare(p, raw, repo),
    { entry } = q;
  requireThat(entry.stamp === b.stamp && direct === (entry.mode === 'kubernetesIntent'));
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
) {
  const { row, nodes: all } = await store.lookup(p, id);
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
  let git: string | undefined,
    createdAt: string | undefined,
    task: string | undefined,
    url: string | undefined,
    reason: string | undefined,
    gitObservedAt: string | undefined,
    mergedAt: string | undefined,
    commit: string | undefined;
  if (row.actor === p.user && readTask && taskId.safeParse(row.task).success) {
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
  if (row.mode === 'git' && (row.proof || (row.base && row.status === 'uncertain'))) {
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
      git = 'unknown';
      reason =
        e instanceof Failure && e.status === 403
          ? 'scmDenied'
          : row.proof
            ? 'unavailable'
            : 'awaitingReceipt';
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
    gitObservedAt,
    mergedAt,
    commit,
    // A delivery timestamp cannot establish when a Composition was observed.
    observedAt: composition
      ? composition.observedAt
      : times.length === items.length
        ? times.sort()[0]
        : (gitObservedAt ?? changed),
  };
}
