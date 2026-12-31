import { projection } from './projection';
import { order, type Product } from './gitops';
import { z } from 'zod';
import { readStack } from './commands';
import { trace } from './trace';
import { Failure, hash, requireThat, summary } from './contract';
import { authorized, resources, client, runtime, permit } from './access';
import { selectLibrary, sourceOf, targetOf, type Session } from './libraries';
import { receiptFor, type Repository, type RepoScope } from './scm';
import { publicationReceipt } from './publishing';
import { snapshot } from './snapshot';
import { authorizedEntries } from './audience';
import { ref } from './offering';
import { sha256 } from './offering';

const sha = z.string().regex(/^[0-9a-f]{40}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const evidence = z.object({
  receipt: publicationReceipt.optional(),
  number: z.number().int().positive().safe(),
  head: sha,
  branch: z.string().regex(/^iacstack\/[0-9a-f]{32}$/),
  createdAt: z.iso.datetime().max(30),
  files: z
    .array(z.object({ path: z.string().max(256), digest }))
    .min(1)
    .max(12),
});
export type Evidence = z.infer<typeof evidence>;
export type Observation = {
  state: 'open' | 'closed' | 'merged';
  url: string;
  mergedAt?: string;
  commit?: string;
};
const receipt = z.object({ binding: digest, proof: evidence });
const selection = z.object({
  mode: z.enum(['design', 'consume']),
  catalog: z.string(),
  destination: z.string().optional(),
});
export function templateDestination(p: Session, product: Product, environment: string) {
  const matches = p.access.filter(
    (a) =>
      a.grant.user === p.user &&
      a.allowed('template') &&
      a.scope.environment === environment &&
      a.scope.catalog?.templates.includes(product),
  );
  permit(matches.length === 1);
  return matches[0];
}
const scoped = z.object({
  cluster: z.string(),
  namespace: z.string(),
  mode: z.enum(['design', 'consume']),
});
async function context(p: Session, raw: unknown, id: string, repo: Repository, product?: Product) {
  if (product || !selection.safeParse(raw).success) {
    const params = product ? order.parse(raw) : undefined;
    const legacy = product ? undefined : scoped.parse(raw);
    const matches =
      product && params
        ? [templateDestination(p, product, params.environment)]
        : p.access.filter(
            (a) =>
              legacy &&
              a.grant.user === p.user &&
              a.allowed(legacy.mode) &&
              a.scope.cluster === legacy.cluster &&
              a.scope.namespace === legacy.namespace &&
              (a.scope.catalog?.golden ||
                a.scope.catalog?.registry ||
                (a.scope.platformLab &&
                  !a.scope.platformLab.direct &&
                  z.object({ model: z.literal('composition') }).safeParse(raw).success)),
          );
    permit(matches.length === 1);
    const { scope, grant } = matches[0];
    permit(scope.catalog);
    return {
      scope,
      binding: hash([
        id,
        p.user,
        product ?? 'golden',
        scope.cluster,
        scope.namespace,
        scope.team,
        scope.environment,
        scope.catalog,
        grant.identity,
        grant.actions,
        grant.catalogVersions,
        params ?? raw,
      ]),
    };
  }
  const input = selection.parse(raw),
    a = await snapshot(selectLibrary(p, input.catalog), repo);
  permit(a.grant.mode === input.mode);
  const target = input.mode === 'consume' ? targetOf(a, input.destination) : undefined;
  const scope = target?.scope ?? sourceOf(a);
  if (target && a.config.audience) {
    const pin = z.object({ ref }).parse(raw).ref;
    permit(
      authorizedEntries(a, a.config.registry.entries, target.key).some(
        (r) =>
          r.kind === pin.kind &&
          r.id === pin.id &&
          r.version === pin.version &&
          r.digest === pin.digest,
      ),
    );
  }
  return {
    scope,
    binding: hash([
      id,
      p.user,
      a.grant,
      a.config.source,
      scope.catalog?.repository,
      scope.catalog?.owner,
      scope.catalog?.branch,
      scope.catalog?.host,
      ...(scope.catalog?.publishing ? [scope.catalog.publishing] : []),
      scope.cluster,
      scope.namespace,
      scope.root,
      raw,
    ]),
  };
}

// The action records only a verified readback. Task parameters are never proof.
export function capture(
  repo: Repository,
  p: Session,
  raw: unknown,
  id: string,
  product?: Product,
  request?: string,
) {
  let record: string | undefined;
  const bound: Repository = async (s, ctx) => {
    const api = await repo(s, ctx);
    if (
      !api.observe ||
      !p.user ||
      (!product && !selection.safeParse(raw).success && !scoped.safeParse(raw).success)
    )
      return api;
    return {
      ...api,
      async publish(change) {
        const { binding } = await context(p, raw, id, repo, product);
        const files = change.files.map((f) => ({ path: f.path, digest: sha256(f.content) }));
        const base = change.base ?? (await api.revision?.());
        const expected = base ? { base, task: id, request, files, branch: change.head } : undefined;
        // A separate, read-only session confirms the result. Reserve space for
        // the largest proof before a provider can mutate a repository.
        const reader = await repo(s);
        permit(reader.observe);
        if (reader.find) {
          permit(expected);
          const number = Number.MAX_SAFE_INTEGER;
          const proof = evidence.parse({
            number,
            files,
            branch: change.head,
            head: expected.base,
            createdAt: '9999-12-31T23:59:59.999999999Z',
            receipt: receiptFor(s, expected, number),
          });
          requireThat(
            Buffer.byteLength(JSON.stringify({ binding, proof })) <= 8192,
            413,
            'TooLarge',
          );
        }
        let url: string;
        try {
          url = await api.publish({
            ...change,
            base,
            request,
            description: change.description + (request ? ' Request ' + request + '.' : ''),
          });
        } catch (error) {
          if (error instanceof Failure || error instanceof z.ZodError) throw error;
          if (!reader.find || !expected || ctx?.signal?.aborted) throw error;
          const proof = evidence.parse(await reader.find(expected));
          permit(proof.receipt);
          record = JSON.stringify({ binding, proof });
          return proof.receipt.url;
        }
        const number = Number(url.split('/').at(-1));
        const receipt = reader.find && expected ? receiptFor(s, expected, number) : undefined;
        const proof = await reader.observe(number, change.head, files, undefined, receipt);
        requireThat(proof.observation.url === url);
        record = JSON.stringify({ binding, proof: evidence.parse(proof.proof) });
        return url;
      },
    };
  };
  return { bound, receipt: () => record };
}
export type TaskRead = (suffix: string) => Promise<unknown>;
export async function observeTask(p: Session, id: string, read: TaskRead, repo: Repository) {
  permit(/^[a-zA-Z0-9_-]{1,128}$/.test(id));
  const task = z
    .object({
      id: z.literal(id),
      status: z.string(),
      spec: z.object({
        user: z.object({ ref: z.literal(p.user) }),
        templateInfo: z.object({
          entityRef: z.enum([
            'template:default/iacstack-golden',
            'template:default/iacstack-instance',
            'template:default/iacstack-environment',
          ]),
        }),
        steps: z.tuple([
          z.object({
            id: z.literal('propose'),
            action: z.enum(['iacstack:golden', 'iacstack:propose']),
          }),
        ]),
        parameters: z.unknown(),
        output: z.object({ iacstackReceipt: z.string().optional() }),
      }),
    })
    .safeParse(await read(''));
  permit(task.success);
  const { status, spec } = task.data;
  const product = (['instance', 'environment'] as const).find(
    (k) => spec.templateInfo.entityRef === 'template:default/iacstack-' + k,
  );
  permit(spec.steps[0].action === (product ? 'iacstack:propose' : 'iacstack:golden'));
  const goldenParams = z
    .object({ payload: z.string().max(49152), confirmation: z.uuid().optional() })
    .safeParse(spec.parameters);
  const params = order.safeParse(spec.parameters);
  permit(product ? params.success : goldenParams.success);
  if (status === 'open' || status === 'processing') return { state: 'submitted' };
  if (
    status !== 'completed' ||
    spec.output.iacstackReceipt !== '${{ steps.propose.output.receipt }}'
  )
    return { state: 'unknown' };
  const payload: unknown = product ? params.data : JSON.parse(goldenParams.data!.payload);
  if (!product && !selection.safeParse(payload).success && !scoped.safeParse(payload).success)
    return { state: 'unknown' };
  const { scope, binding } = await context(p, payload, id, repo, product);
  const events = z
    .array(z.object({ type: z.string(), taskId: z.string(), body: z.unknown() }))
    .max(1000)
    .parse(await read('/events'));
  const complete = events.filter((e) => e.type === 'completion' && e.taskId === id);
  if (complete.length !== 1) return { state: 'unknown' };
  const output = z
    .object({ output: z.object({ iacstackReceipt: z.string().max(8192) }) })
    .safeParse(complete[0].body);
  if (!output.success || !output.data.output.iacstackReceipt) return { state: 'unknown' };
  const { binding: stored, proof } = receipt.parse(JSON.parse(output.data.output.iacstackReceipt));
  permit(binding === stored);
  if (proof.receipt)
    permit(proof.receipt.task === id && proof.receipt.request === goldenParams.data?.confirmation);
  const api = await repo(scope);
  if (!api.observe) return { state: 'unknown' };
  const result = await api.observe(
    proof.number,
    proof.branch,
    proof.files,
    proof.head,
    proof.receipt,
  );
  requireThat(result.proof.createdAt === proof.createdAt);
  const targets =
    result.observation.state === 'merged' && result.observation.commit
      ? await delivery(p, id, scope, proof, result.observation.commit, result.observation.url, repo)
      : [];
  return {
    ...(targets.length ? { targets } : {}),
    ...result.observation,
    createdAt: proof.createdAt,
    observedAt: new Date().toISOString(),
  };
}

export async function taskJson(
  url: string,
  token: string,
  submission?: { templateRef: string; values: Record<string, unknown> },
) {
  const response = await fetch(url, {
    ...(submission ? { method: 'POST', body: JSON.stringify(submission) } : {}),
    headers: {
      Authorization: 'Bearer ' + token,
      ...(submission ? { 'Content-Type': 'application/json' } : {}),
    },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  requireThat(response.status !== 403 && response.status !== 404, 403, 'Forbidden');
  requireThat(
    (!submission || response.status === 201) && response.ok && response.body,
    503,
    'Unavailable',
  );
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      requireThat(size <= 262144, 413, 'TooLarge');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

// A catalog grant alone can never read cluster or execution evidence.
export async function delivery(
  p: Session,
  id: string,
  scope: RepoScope,
  proof: Evidence,
  commit: string,
  url: string,
  repo: Repository,
  request?: { owner: string; names: string[]; connect: typeof client },
) {
  const matches = p.access.filter(
    (a) =>
      a.scope.cluster === scope.cluster &&
      a.scope.namespace === scope.namespace &&
      a.grant.provenance &&
      (request
        ? (!a.group || a.group === request.owner) && a.allowed('observeIntent')
        : ['fleet', 'detail', 'requests', 'execution'].every((v) =>
            a.allowed(v as 'fleet' | 'detail' | 'requests' | 'execution'),
          )),
  );
  if (matches.length !== 1) return [];
  const a = matches[0],
    g = a.scope.catalog,
    dest = scope.catalog;
  if (
    !g ||
    !dest ||
    g.repository !== dest.repository ||
    g.owner !== dest.owner ||
    g.branch !== dest.branch ||
    (g.host ?? 'github.com') !== dest.host ||
    (g.provider ?? 'github') !== dest.provider ||
    hash(g.publishing ?? null) !== hash(dest.publishing ?? null)
  )
    return [];
  const targets = [];
  for (const file of proof.files) {
    const root = scope.root ?? 'infra';
    const receipts = a.scope.links?.receipts.filter(
      (r) =>
        (!request || request.names.includes(r.name)) &&
        r.review?.task === id &&
        r.review.head === proof.head &&
        r.review.number === proof.number &&
        r.revision === commit &&
        file.path === [root, scope.cluster, scope.namespace, r.name + '.yaml'].join('/'),
    );
    if (receipts?.length !== 1) continue;
    try {
      const receipt = receipts[0];
      const c = await (request?.connect ?? client)(a);
      if (request) permit(await authorized(c, 'get', resources.stack, receipt.name));
      if (!(await runtime(c))) continue;
      const { stack, rawSpec } = await readStack(c, receipt.name);
      if (receipt.uid !== stack.metadata.uid || receipt.generation !== stack.metadata.generation)
        continue;
      const origin = await trace(c, stack, rawSpec, repo, root, !!request);
      if (
        (request && !origin.application) ||
        origin.proposal !== url ||
        origin.revision !== commit ||
        origin.task !== '/create/tasks/' + id
      )
        continue;
      const row = summary(stack);
      targets.push({
        name: row.name,
        sync: origin.application ? 'Synced' : 'Unknown',
        ...(a.allowed('observeIntent')
          ? projection(c, stack, rawSpec)
          : { state: row.current === true ? row.state : 'unknown' }),
        drift: row.current === true ? row.drift : 'Unknown',
        observedAt: new Date().toISOString(),
      });
    } catch {
      /* A missing cluster must not erase an independent Git observation. */
    }
  }
  return targets;
}
