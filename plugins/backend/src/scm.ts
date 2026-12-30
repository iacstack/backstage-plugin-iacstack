import { preloaded } from './preloaded';
import type { Evidence, Observation } from './proposals';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { resolveSafeChildPath } from '@backstage/backend-plugin-api';
import type { Config } from '@backstage/config';
import type { ActionContext } from '@backstage/plugin-scaffolder-node';
import { permit, Scope, supported } from './access';
import { Failure, hash, label, requireThat } from './contract';
import { publicationReceipt, reviewId, type PublicationReceipt } from './publishing';
import { hostRegistry, type HostPublishing } from './scmHost';
export type { HostPublishing } from './scmHost';
export type Correlation = {
  branch: string;
  files: Evidence['files'];
  base: string;
  task: string;
  request?: string;
};
type Catalog = NonNullable<Scope['catalog']>;
export type Change = {
  request?: string;
  base?: string;
  files: { path: string; content: string }[];
  head: string;
  title: string;
  description: string;
  reserved: string[];
};
export type EvidenceRef = { number: number; head: string; task: string };
export type Review = {
  snapshot?(
    revision: string,
    trust: { reviewers: string[]; owners: string[] },
  ): Promise<{ policy: string; files: { path: string; text: string; commit: string }[] }>;
  find?(expected: Correlation): Promise<Evidence>;
  observe?(
    number: number,
    branch: string,
    files: Evidence['files'],
    expectedHead?: string,
    receipt?: PublicationReceipt,
  ): Promise<{ proof: Evidence; observation: Observation }>;
  resolveRelease?(repository: string, release: string): Promise<string>;
  verify?(ref: EvidenceRef, merged: string): Promise<boolean>;
  manifest?(name: string, commit: string): Promise<string>;
  revision?(): Promise<string>;
  read(path: string, commit: string): Promise<string>;
  publish(change: Change): Promise<string>;
};
export type Context = Pick<
  ActionContext<Record<string, never>>,
  'createTemporaryDirectory' | 'task' | 'getInitiatorCredentials' | 'signal' | 'isDryRun'
>;
export type RepoScope = Pick<Scope, 'catalog'> & {
  cluster?: string;
  namespace?: string;
  root?: string;
  preloaded?: { file: string; digest: string; expires: string };
  purpose?: 'design' | 'consume';
};
export type Repository = (s: RepoScope, ctx?: Context) => Promise<Review>;

export function unavailable(g: Catalog) {
  if (g.provider === 'azure')
    return 'Azure DevOps unavailable. No reviewed PR action for existing repositories.';
  if (g.provider === 'bitbucketCloud' || g.provider === 'bitbucketServer')
    return 'Bitbucket unavailable. Existing source branches cannot be safely reused.';
  return undefined;
}

export function blueprintPath(path: string) {
  const [, name, version] = path.split('/');
  return (
    path.split('/').length === 3 &&
    (path.startsWith('blueprints/') || path.startsWith('offerings/')) &&
    label.max(26).safeParse(name).success &&
    /^v[1-9][0-9]{0,5}\.yaml$/.test(version)
  );
}
// Recheck generated paths before any provider request or workspace write.
export function validateChange(scope: RepoScope, change: Change) {
  const paths = change.files.map((f) => f.path);
  const expected = new Set<string>();
  if (paths.length === 1 && blueprintPath(paths[0])) {
    permit(scope.purpose !== 'consume');
    expected.add(paths[0]);
  } else
    for (const path of paths) {
      permit(scope.purpose !== 'design' && scope.cluster && scope.namespace);
      const root = [scope.root ?? 'infra', scope.cluster, scope.namespace, ''].join('/');
      const name = path.slice(root.length).replace(/\.(?:json|yaml)$/, '');
      permit(
        path.startsWith(root) &&
          label.safeParse(name).success &&
          /\.(?:json|yaml)$/.test(path) &&
          !expected.has(path),
      );
      for (const ext of ['yaml', 'yml', 'json']) expected.add(root + name + '.' + ext);
    }
  permit(
    paths.length > 0 &&
      paths.length <= 12 &&
      /^iacstack\/[0-9a-f]{32}$/.test(change.head) &&
      change.reserved.length === expected.size &&
      change.reserved.every((path) => expected.delete(path)),
  );
}
// Never expose native action inputs, provider responses, credentials or the
// caller's workspace. Only the outer, governed action has public outputs.
export async function isolated(ctx: Context, change: Change) {
  permit(
    !ctx.isDryRun &&
      !ctx.signal?.aborted &&
      change.files.length &&
      /^iacstack\/[0-9a-f]{32}$/.test(change.head),
  );
  const workspacePath = await mkdtemp(join(await ctx.createTemporaryDirectory(), 'proposal-'));
  for (const f of change.files) {
    const path = resolveSafeChildPath(workspacePath, f.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, f.content, { flag: 'wx', mode: 0o600 });
  }
  const outputs = new Map<string, unknown>();
  const quiet = () => undefined;
  const logger: ActionContext<Record<string, never>>['logger'] = {
    info: quiet,
    warn: quiet,
    debug: quiet,
    error: quiet,
    child: () => logger,
  };
  const context = {
    workspacePath,
    logger,
    task: ctx.task,
    signal: ctx.signal,
    getInitiatorCredentials: () => ctx.getInitiatorCredentials(),
    createTemporaryDirectory: () => ctx.createTemporaryDirectory(),
    output(key: string, value: unknown) {
      outputs.set(key, value);
    },
  };
  return { context, outputs };
}

export type Adapter = Omit<Review, 'find'> & {
  candidates?(expected: Correlation): Promise<number[]>;
};

export function reviewLinks(g: Catalog) {
  const repository = 'https://' + (g.host ?? 'github.com') + '/' + g.owner + '/' + g.repository;
  const gl = g.provider === 'gitlab';
  return {
    repository,
    review:
      repository +
      '/' +
      (g.publishing?.reviewPath ?? (g.publishing ? 'reviews' : gl ? '-/merge_requests' : 'pull')) +
      '/',
    commit: repository + '/' + (g.publishing?.commitPath ?? (gl ? '-/commit' : 'commit')) + '/',
  };
}

export function receiptFor(
  s: RepoScope,
  expected: Pick<Correlation, 'base' | 'task' | 'request'>,
  number: number,
) {
  const g = s.catalog;
  permit(g);
  const { repository, review } = reviewLinks(g);
  return publicationReceipt.parse({
    version: 'v1',
    binding: hash([
      g.provider ?? 'github',
      repository,
      g.branch,
      g.publishing,
      s.cluster,
      s.namespace,
      s.root ?? 'infra',
    ]),
    repository,
    target: g.branch,
    base: expected.base,
    task: expected.task,
    request: expected.request,
    url: review + reviewId.parse(number),
  });
}

export function repository(config: Config, bindings?: HostPublishing): Repository {
  const registered = hostRegistry(bindings);
  type Compat = (s: RepoScope, ctx?: Context) => Promise<Adapter>;
  let compatibility: Compat | undefined, readers: Compat | undefined;
  async function legacy(s: RepoScope, ctx?: Context) {
    try {
      if (!ctx) {
        readers ??= (await import('./scmCompat')).compatibleRepository(
          config.getOptionalConfig('iacstack.readAccess') ?? config,
        );
        return await readers(s);
      }
      compatibility ??= (await import('./scmCompat')).compatibleRepository(config);
      return await compatibility(s, ctx);
    } catch (e) {
      if (
        e instanceof Error &&
        'code' in e &&
        (e.code === 'MODULE_NOT_FOUND' || e.code === 'ERR_MODULE_NOT_FOUND')
      )
        throw new Failure(422, 'MissingProviderPeer');
      throw e;
    }
  }
  return async (s, ctx) => {
    if (s.preloaded) return preloaded(s);
    const g = s.catalog;
    permit(g && (g.provider === 'registered') === !!g.publishing);
    supported(
      !unavailable(g) && !config.getOptionalBoolean('scaffolder.requireScmUserCredentials'),
    );
    const { candidates, observe, ...api } =
      g.provider === 'registered' ? await registered(s, ctx) : await legacy(s, ctx);
    if (!observe) return api;
    const check: NonNullable<Review['observe']> = async (
      number,
      branch,
      files,
      expectedHead,
      receipt,
    ) => {
      if (receipt) {
        publicationReceipt.parse(receipt);
        const expected = receiptFor(s, receipt, number);
        requireThat(
          expected.binding === receipt.binding &&
            expected.repository === receipt.repository &&
            expected.target === receipt.target &&
            expected.url === receipt.url,
        );
      } else permit(!g.publishing);
      const result = await observe(number, branch, files, expectedHead, receipt);
      if (receipt) {
        requireThat(result.observation.url === receipt.url);
        result.proof.receipt = receipt;
      }
      return result;
    };
    return {
      ...api,
      observe: check,
      ...(candidates
        ? {
            async find(expected: Correlation) {
              const ids = await candidates(expected);
              requireThat(ids.length === 1, 409, 'Unconfirmed');
              const number = reviewId.parse(ids[0]);
              const receipt = receiptFor(s, expected, number);
              return (await check(number, expected.branch, expected.files, undefined, receipt))
                .proof;
            },
          }
        : {}),
    };
  };
}
