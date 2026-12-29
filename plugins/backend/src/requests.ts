import { experimental, isComposition } from './versions';
import { z } from 'zod';
import { parse } from 'yaml';
import { isDeepStrictEqual as equal } from 'node:util';
import { apiVersion, digest, dns, Failure, hash, metadata, requireThat } from './contract';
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
    (x) => x.scope.cluster === target.scope.cluster && x.scope.namespace === target.scope.namespace,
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
export async function confirm(store: RequestStore, p: Session, raw: unknown, repo: Repository) {
  const { entry, preview } = await prepare(p, raw, repo);
  return {
    ...preview,
    confirmation: await store.issue(entry),
    delivery: entry.mode,
    owner: entry.owner,
  };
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
    isComposition(t.version) &&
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
// The 0.8.5 and pinned experimental CRDs default both flags on CREATE. Keep every other field exact.
function admittedSpec(expected: Record<string, unknown>, actual: unknown, version?: string) {
  if (equal(expected, actual)) return true;
  if (version !== 'v0.8.5' && version !== experimental.version) return false;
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
  if (b.op === 'finish') {
    const { row, nodes } = await store.lookup(p, id);
    const r = selection.parse(raw),
      a = selectLibrary(p, r.catalog),
      t = targetOf(a, r.destination);
    permit(
      row.actor === p.user &&
        row.task === b.task &&
        row.stamp === b.stamp &&
        row.mode === 'git' &&
        boundary(a, t.key) === row.boundary,
    );
    const proof = evidence.parse(
      z.object({ proof: z.unknown() }).parse(checkedJson(b.receipt ?? '')).proof,
    );
    const paths = nodes.map((n) =>
      [t.scope.root, t.scope.cluster, t.scope.namespace, n.name + '.yaml'].join('/'),
    );
    permit(
      proof.branch === 'iacstack/' + hash([...paths].sort()).slice(0, 32) &&
        proof.files.length === nodes.length &&
        nodes.every((n, i) =>
          proof.files.some((f) => f.path === paths[i] && f.digest === n.digest),
        ),
    );
    const api = await repo(t.scope);
    permit(api.observe);
    const result = await api.observe(proof.number, proof.branch, proof.files, proof.head);
    requireThat(result.proof.createdAt === proof.createdAt);
    await store.record(id, 'proposed', { expected: 'uncertain', proof });
    return { id };
  }
  const q = await prepare(p, raw, repo),
    { entry, target, preview } = q;
  requireThat(entry.stamp === b.stamp && direct === (entry.mode === 'kubernetesIntent'));
  const docs = direct ? ordered(q) : [];
  const physical = hash([target.scope.cluster, target.scope.namespace]);
  if (!(await store.reserve(entry, id, b.task, preview.files, physical)))
    return { id, replay: true };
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
) {
  const { row, nodes } = await store.lookup(p, id);
  const a = (p.historyLibraries ?? p.libraries)?.find(
    (g) =>
      g.config.id === row.catalog &&
      g.grant.destinations.includes(row.destination) &&
      boundary(g, row.destination) === row.boundary,
  );
  permit(a);
  const { scope, runtime: profile } = targetOf(a, row.destination);
  const items = nodes.map((n) => ({
    name: n.name,
    dependencies: JSON.parse(n.dependencies),
    status: row.mode === 'git' ? row.status : n.status,
    state: 'unknown',
  }));
  let git: string | undefined, createdAt: string | undefined;
  if (row.mode === 'git' && row.proof) {
    const proof = evidence.parse(JSON.parse(row.proof));
    createdAt = proof.createdAt;
    try {
      const api = await repo(scope);
      permit(api.observe);
      const result = await api.observe(proof.number, proof.branch, proof.files, proof.head);
      requireThat(result.proof.createdAt === createdAt);
      const o = result.observation;
      git = o.state;
      if (o.state === 'merged' && o.commit) {
        const targets = await delivery(p, row.task, scope, proof, o.commit, o.url, repo);
        for (const item of items)
          Object.assign(
            item,
            targets.find((t) => t.name === item.name),
          );
      }
    } catch {
      git = 'unknown';
    }
  }
  if (row.mode === 'kubernetesIntent') {
    const access = p.access.find(
      (v) =>
        v.scope.cluster === scope.cluster &&
        v.scope.namespace === scope.namespace &&
        v.allowed('observeIntent'),
    );
    if (access)
      try {
        const c = await connect(access);
        permit(isComposition(profile?.version) && (await runtime(c)) === profile.version);
        for (const [i, n] of nodes.entries())
          if (n.uid)
            try {
              permit(await authorized(c, 'get', resources.stack, n.name));
              const { stack, rawSpec } = await readStack(c, n.name);
              requireThat(
                stack.metadata.uid === n.uid && stack.metadata.generation === n.generation,
              );
              Object.assign(items[i], projection(c, stack, rawSpec));
            } catch {
              /* preserve the receipt only */
            }
      } catch {
        /* no inference from a missing reader */
      }
  }
  const { item, version, owner, destination, mode, status, created } = row;
  return {
    id,
    item,
    version,
    owner,
    destination,
    mode,
    status,
    created,
    git,
    createdAt,
    items,
    observedAt: new Date().toISOString(),
  };
}
