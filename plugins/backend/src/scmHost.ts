// Public host contract. A writer has no way to supply a link or a proof.
// Reader credentials remain inside the host's independently registered factory.
import { z } from 'zod';
import { permit, supported } from './access';
import { label, requireThat } from './contract';
import { sha256 } from './offering';
import { key, reviewId, sha, taskId } from './publishing';
import {
  blueprintPath,
  isolated,
  validateChange,
  reviewLinks,
  type Adapter,
  type Context,
  type Correlation,
  type RepoScope,
  type Review,
} from './scm';

const identity = z
  .object({
    contract: z.literal('v1'),
    id: key,
    repositoryKey: key,
    bindingRevision: key,
    repository: z.string().max(512).startsWith('https://'),
    target: label,
  })
  .strict();
const content = z
  .string()
  .min(1)
  .max(35000)
  .refine((s) => Buffer.byteLength(s) <= 35000);
const regular = z
  .object({ path: z.string().min(1).max(256), mode: z.literal('100644'), content })
  .strict();
const files = z.array(regular).min(1).max(12);
const inspected = z
  .object({
    number: reviewId,
    url: z.string().max(1024),
    repository: z.string().max(512),
    target: label,
    branch: z.string().regex(/^iacstack\/[0-9a-f]{32}$/),
    task: taskId,
    request: z.uuid().optional(),
    head: sha,
    parents: z.tuple([sha]),
    createdAt: z.iso.datetime(),
    autoMerge: z.literal(false),
    complete: z.literal(true),
    additionsOnly: z.literal(true),
    files,
    state: z.enum(['open', 'closed', 'merged']),
    merge: z
      .object({
        commit: sha,
        mergedAt: z.iso.datetime(),
        reviewedHead: sha,
        files,
      })
      .strict()
      .optional(),
  })
  .strict();
const snapshotData = z
  .object({
    policy: content,
    files: z
      .array(
        z.object({ path: z.string().refine(blueprintPath), text: content, commit: sha }).strict(),
      )
      .max(100),
  })
  .strict();
type Reader = {
  revision(): Promise<string>;
  read?(path: string, commit: string): Promise<z.infer<typeof regular> & { commit: string }>;
  resolveRelease?: Review['resolveRelease'];
  snapshot?: Review['snapshot'];
  prepare?(
    branch: string,
    reserved: readonly string[],
  ): Promise<{ base: string; conflicts: string[]; branchExists: boolean }>;
  find?(expected: Correlation): Promise<number[]>;
  inspect?(number: number): Promise<z.infer<typeof inspected>>;
};
type Writer = (
  change: Readonly<{
    task: string;
    request?: string;
    base: string;
    head: string;
    title: string;
    description: string;
    files: readonly Readonly<{ path: string; content: string; digest: string }>[];
    reserved: readonly string[];
  }>,
  context: Omit<Awaited<ReturnType<typeof isolated>>['context'], 'output'>,
) => Promise<number>;
type Registration<T> = z.infer<typeof identity> & { create: () => T };
export type HostPublishing = {
  readers: readonly Registration<Reader>[];
  writers?: readonly Registration<Writer>[];
};

function registrations<T>(entries: readonly Registration<T>[]) {
  const map = new Map<string, Registration<T>>();
  for (const { create, ...rest } of entries) {
    const subject = identity.parse(rest);
    permit(!map.has(subject.id) && typeof create === 'function');
    map.set(subject.id, { ...subject, create });
  }
  return map;
}

export function hostRegistry(bindings?: HostPublishing) {
  const readers = registrations(bindings?.readers ?? []);
  const writers = registrations(bindings?.writers ?? []);
  return async (scope: RepoScope, ctx?: Context): Promise<Adapter> => {
    const g = scope.catalog;
    permit(g?.publishing);
    const binding = g.publishing;
    const links = reviewLinks(g);
    function match<T>(r?: Registration<T>) {
      supported(
        r &&
          r.contract === binding.contract &&
          r.repositoryKey === binding.repositoryKey &&
          r.bindingRevision === binding.bindingRevision &&
          r.repository === links.repository &&
          r.target === g!.branch,
      );
      return r.create;
    }
    const reader = match(readers.get(binding.reader))();
    const revision = async () => sha.parse(await reader.revision());
    const read = async (path: string, commit: string) => {
      supported(reader.read);
      const blob = regular
        .extend({ commit: sha })
        .parse(await reader.read(path, sha.parse(commit)));
      requireThat(blob.path === path && blob.commit === commit);
      return blob.content;
    };
    const inspect = async (number: number) => {
      supported(reader.inspect);
      const p = inspected.parse(await reader.inspect(reviewId.parse(number)));
      requireThat(
        p.number === number &&
          p.repository === links.repository &&
          p.target === g.branch &&
          p.url === links.review + number &&
          (p.state === 'merged') === !!p.merge,
      );
      if (p.merge)
        requireThat(
          p.merge.reviewedHead === p.head &&
            Date.parse(p.merge.mergedAt) >= Date.parse(p.createdAt),
        );
      return p;
    };
    return {
      revision,
      async read(path, commit) {
        permit(blueprintPath(path));
        return read(path, commit);
      },
      async manifest(name, commit) {
        permit(scope.cluster && scope.namespace);
        return read(
          [scope.root ?? 'infra', scope.cluster, scope.namespace, label.parse(name) + '.yaml'].join(
            '/',
          ),
          commit,
        );
      },
      async resolveRelease(repository, release) {
        supported(reader.resolveRelease);
        return sha.parse(await reader.resolveRelease(repository, release));
      },
      async snapshot(rev, trust) {
        supported(scope.purpose === 'design' && reader.snapshot);
        const result = snapshotData.parse(
          await reader.snapshot(sha.parse(rev), structuredClone(trust)),
        );
        requireThat(new Set(result.files.map((f) => f.path)).size === result.files.length);
        return result;
      },
      async verify(ref, merged) {
        const p = await inspect(ref.number);
        return p.task === ref.task && p.head === ref.head && p.merge?.commit === merged;
      },
      async candidates(expected) {
        supported(reader.find);
        return z
          .array(reviewId)
          .length(1)
          .parse(await reader.find(structuredClone(expected)));
      },
      async observe(number, branch, expected, head, receipt) {
        permit(receipt);
        const p = await inspect(number);
        requireThat(
          p.task === receipt.task &&
            p.request === receipt.request &&
            p.branch === branch &&
            p.parents[0] === receipt.base &&
            (!head || p.head === head),
        );
        for (const actual of p.merge ? [p.files, p.merge.files] : [p.files]) {
          const paths = new Map(expected.map((f) => [f.path, f.digest]));
          requireThat(paths.size === expected.length && actual.length === paths.size);
          for (const f of actual)
            requireThat(paths.get(f.path) === sha256(f.content) && paths.delete(f.path));
        }
        return {
          proof: { number, branch, head: p.head, files: expected, createdAt: p.createdAt },
          observation: {
            state: p.state,
            url: p.url,
            ...(p.merge ? { commit: p.merge.commit, mergedAt: p.merge.mergedAt } : {}),
          },
        };
      },
      async publish(change) {
        validateChange(scope, change);
        supported(ctx && reader.prepare && reader.find && reader.inspect);
        const writer = match(writers.get(binding.writer));
        const task = taskId.parse(ctx.task.id);
        const base = sha.parse(change.base);
        permit(change.description.includes('. Task ' + task + '. Review target'));
        const frozen = Object.freeze({
          base,
          head: change.head,
          title: change.title,
          description: change.description,
          task,
          request: change.request,
          files: Object.freeze(
            change.files.map((f) =>
              Object.freeze({
                path: f.path,
                content: content.parse(f.content),
                digest: sha256(f.content),
              }),
            ),
          ),
          reserved: Object.freeze([...change.reserved]),
        });
        const check = z
          .object({
            base: sha,
            conflicts: z.array(z.string()).length(0),
            branchExists: z.literal(false),
          })
          .strict()
          .parse(await reader.prepare(frozen.head, frozen.reserved));
        requireThat(check.base === base);
        const { context } = await isolated(ctx, { ...change, files: [...frozen.files] });
        const { workspacePath, signal, logger, getInitiatorCredentials, createTemporaryDirectory } =
          context;
        permit(!signal?.aborted);
        const number = reviewId.parse(
          await writer()(frozen, {
            workspacePath,
            signal,
            logger,
            task: { id: task },
            getInitiatorCredentials,
            createTemporaryDirectory,
          }),
        );
        return links.review + number;
      },
    };
  };
}
