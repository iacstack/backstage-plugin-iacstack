import { preloaded } from './preloaded';
import type { Evidence, Observation } from './proposals';
import { sha256 } from './offering';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { resolveSafeChildPath } from '@backstage/backend-plugin-api';
import type { Config } from '@backstage/config';
import { DefaultGithubCredentialsProvider, ScmIntegrations } from '@backstage/integration';
import { createPublishGithubPullRequestAction } from '@backstage/plugin-scaffolder-backend-module-github';
import { createPublishGitlabMergeRequestAction } from '@backstage/plugin-scaffolder-backend-module-gitlab';
import type { ActionContext } from '@backstage/plugin-scaffolder-node';
import { Gitlab } from '@gitbeaker/rest';
import { Octokit } from 'octokit';
import { createPullRequest } from 'octokit-plugin-create-pull-request';
import { z } from 'zod';
import { permit, Scope, supported } from './access';
import { Failure, requireThat, label } from './contract';

type Catalog = NonNullable<Scope['catalog']>;
type Change = {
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
  observe?(
    number: number,
    branch: string,
    files: Evidence['files'],
    expectedHead?: string,
  ): Promise<{ proof: Evidence; observation: Observation }>;
  resolveRelease?(repository: string, release: string): Promise<string>;
  verify?(ref: EvidenceRef, merged: string): Promise<boolean>;
  manifest?(name: string, commit: string): Promise<string>;
  revision?(): Promise<string>;
  read(path: string, commit: string): Promise<string>;
  publish(change: Change): Promise<string>;
};
type Context = Pick<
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

function blueprintPath(path: string) {
  const [, name, version] = path.split('/');
  return (
    path.split('/').length === 3 &&
    (path.startsWith('blueprints/') || path.startsWith('offerings/')) &&
    label.max(26).safeParse(name).success &&
    /^v[1-9][0-9]{0,5}\.yaml$/.test(version)
  );
}
// Recheck generated paths before any provider request or workspace write.
function validateChange(scope: RepoScope, change: Change) {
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
function exactPaths(change: Change, paths: string[]) {
  const expected = new Set(change.files.map((f) => f.path));
  requireThat(paths.length === expected.size && paths.every((p) => expected.delete(p)));
}
const sha = z.string().regex(/^[a-f0-9]{40}$/);
function decode(value: unknown) {
  const { content } = z
    .object({
      encoding: z.literal('base64'),
      content: z
        .string()
        .max(48000)
        .regex(/^[A-Za-z0-9+/=\n]+$/),
    })
    .parse(value);
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(content, 'base64'));
}
async function prior(check: Promise<string>) {
  try {
    return await check;
  } catch (e) {
    const err = e as { status?: number; cause?: { response?: { status?: number } } };
    if ((err.status ?? err.cause?.response?.status) === 404) return;
    throw e;
  }
}
async function absent(check: Promise<unknown>) {
  try {
    await check;
  } catch (e) {
    const error = e as { status?: number; cause?: { response?: { status?: number } } };
    if ((error.status ?? error.cause?.response?.status) === 404) return;
    throw e;
  }
  throw new Failure(409, 'AlreadyExists');
}

// Never expose native action inputs, provider responses, credentials or the
// caller's workspace. Only the outer, governed action has public outputs.
async function isolated(ctx: Context, change: Change) {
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

function reviewLink(url: unknown, prefix: string) {
  permit(
    typeof url === 'string' &&
      url.startsWith(prefix) &&
      /^[1-9][0-9]*$/.test(url.slice(prefix.length)),
  );
  return url;
}

export function repository(config: Config): Repository {
  const integrations = ScmIntegrations.fromConfig(config);
  const credentials = DefaultGithubCredentialsProvider.fromIntegrations(integrations);
  return async (s, ctx) => {
    if (s.preloaded) return preloaded(s);
    const g = s.catalog;
    permit(g);
    supported(
      !unavailable(g) && !config.getOptionalBoolean('scaffolder.requireScmUserCredentials'),
    );
    const host = g.host ?? 'github.com',
      provider = g.provider ?? 'github';
    const { owner, repository: repo, branch } = g;
    const project = owner + '/' + repo;
    const manifestPath = (name: string) =>
      [s.root ?? 'infra', s.cluster, s.namespace, label.parse(name) + '.yaml'].join('/');
    const root = 'https://' + host + '/' + project;
    const repoUrl = host + '?owner=' + owner + '&repo=' + repo;
    permit(integrations.byHost(host)?.type === provider);
    if (provider === 'github') {
      const baseUrl = integrations.github.byHost(host)?.config.apiBaseUrl;
      permit(
        baseUrl &&
          (host === 'github.com'
            ? baseUrl === 'https://api.github.com'
            : baseUrl === 'https://' + host + '/api/v3'),
      );
      const { token } = await credentials.getCredentials({ url: root });
      const Client = Octokit.plugin(createPullRequest);
      const api = new Client({
        auth: token,
        baseUrl,
        throttle: { enabled: false },
        retry: { enabled: false },
        request: { redirect: 'error', timeout: 15000 },
        log: { warn: () => {}, error: () => {}, debug: () => {}, info: () => {} },
      });
      const target = { owner, repo };
      const tree = async (commit: string) => {
        const { data } = await api.rest.git.getTree({
          ...target,
          tree_sha: sha.parse(commit),
          recursive: '1',
        });
        supported(data.truncated === false);
        return data.tree;
      };
      return {
        async snapshot(revision, trust) {
          permit(s.purpose === 'design');
          const info = await api.rest.repos.getBranch({ ...target, branch });
          requireThat(info.data.protected && info.data.commit.sha === revision);
          const blobs = await tree(revision);
          const files = blobs.filter((e) => e.path && blueprintPath(e.path));
          const policyPath = '.iacstack/audience.json';
          const entry = blobs.find((e) => e.path === policyPath);
          requireThat(entry && files.length <= 100);
          const verified = async (e: typeof entry, policy: boolean) => {
            const path = e.path;
            requireThat(
              path && e.type === 'blob' && e.mode === '100644' && e.size && e.size <= 32768,
            );
            const history = (
              await api.rest.repos.listCommits({ ...target, sha: revision, path, per_page: 2 })
            ).data;
            requireThat(history.length > 0 && (policy || history.length === 1));
            const commit = sha.parse(history[0].sha);
            const linked = (
              await api.rest.repos.listPullRequestsAssociatedWithCommit({
                ...target,
                commit_sha: commit,
                per_page: 2,
              })
            ).data;
            requireThat(linked.length === 1);
            const pr = linked[0];
            requireThat(
              pr.merged_at &&
                pr.base.ref === branch &&
                pr.base.repo.full_name === project &&
                pr.head.repo?.full_name === project &&
                pr.user &&
                (pr.merge_commit_sha === commit || pr.head.sha === commit),
            );
            const reviews = (
              await api.rest.pulls.listReviews({ ...target, pull_number: pr.number, per_page: 100 })
            ).data;
            requireThat(reviews.length < 100);
            const accepted = new Set<string>();
            for (const review of reviews) {
              const actor = review.user?.login;
              if (!actor || actor === pr.user.login || review.user?.type !== 'User') continue;
              if (
                review.state === 'APPROVED' &&
                review.submitted_at &&
                Date.parse(review.submitted_at) <= Date.parse(pr.merged_at) &&
                review.commit_id === pr.head.sha
              )
                accepted.add(actor);
              else if (review.state !== 'COMMENTED') accepted.delete(actor);
            }
            requireThat(
              (policy ? trust.owners : trust.reviewers).some((name) => accepted.has(name)),
            );
            const reviewed = (await tree(pr.head.sha)).find((x) => x.path === path);
            requireThat(reviewed?.mode === '100644' && reviewed.sha === e.sha);
            return {
              path,
              commit,
              text: decode(
                (await api.rest.git.getBlob({ ...target, file_sha: sha.parse(e.sha) })).data,
              ),
            };
          };
          const policy = (await verified(entry, true)).text;
          const collected = [];
          for (const e of files) collected.push(await verified(e, false));
          return { policy, files: collected };
        },
        async observe(number, headBranch, files, expectedHead) {
          permit(
            Number.isSafeInteger(number) && number > 0 && files.length > 0 && files.length <= 12,
          );
          const { data: p } = await api.rest.pulls.get({ ...target, pull_number: number });
          requireThat(
            p.number === number &&
              p.base.repo.full_name === project &&
              p.base.ref === branch &&
              p.head.repo?.full_name === project &&
              p.head.ref === headBranch &&
              p.html_url === root + '/pull/' + number &&
              p.changed_files === files.length,
          );
          const head = sha.parse(p.head.sha);
          requireThat(!expectedHead || head === expectedHead);
          const verify = async (commit: string) => {
            const entries = await tree(commit);
            for (const file of files) {
              const entry = entries.find((x) => x.path === file.path);
              requireThat(
                entry?.type === 'blob' &&
                  entry.mode === '100644' &&
                  entry.size &&
                  entry.size <= 35000,
              );
              const blob = await api.rest.git.getBlob({
                ...target,
                file_sha: sha.parse(entry.sha),
              });
              requireThat(sha256(decode(blob.data)) === file.digest);
            }
          };
          await verify(head);
          const proof = { number, head, branch: headBranch, createdAt: p.created_at, files };
          const url = p.html_url;
          if (p.merged) {
            const commit = sha.parse(p.merge_commit_sha);
            requireThat(p.merged_at && p.state === 'closed');
            await verify(commit);
            return { proof, observation: { state: 'merged', url, mergedAt: p.merged_at, commit } };
          }
          requireThat(p.state === 'open' || p.state === 'closed');
          return { proof, observation: { state: p.state, url } };
        },
        async resolveRelease(repository, release) {
          const u = new URL(repository);
          permit(u.origin === 'https://' + host && u.protocol === 'https:');
          const [, owner, repo] = u.pathname.split('/');
          const source = { owner, repo };
          const { data } = await api.rest.git.getRef({ ...source, ref: 'tags/' + release });
          requireThat(data.ref === 'refs/tags/' + release);
          if (data.object.type === 'commit') return sha.parse(data.object.sha);
          requireThat(data.object.type === 'tag');
          const tag = await api.rest.git.getTag({ ...source, tag_sha: sha.parse(data.object.sha) });
          requireThat(tag.data.tag === release && tag.data.object.type === 'commit');
          return sha.parse(tag.data.object.sha);
        },
        async verify(r, merged) {
          const { data: p } = await api.rest.pulls.get({ ...target, pull_number: r.number });
          return (
            p.number === r.number &&
            p.merged &&
            p.merge_commit_sha === merged &&
            p.base.ref === branch &&
            p.base.repo.full_name === project &&
            p.head.repo?.full_name === project &&
            p.head.sha === r.head &&
            p.body?.includes('. Task ' + r.task + '. Review target') === true &&
            p.html_url === root + '/pull/' + r.number
          );
        },
        async manifest(name, commit) {
          const f = (await tree(commit)).find((x) => x.path === manifestPath(name));
          permit(f?.type === 'blob' && f.mode === '100644' && f.size && f.size <= 35000);
          return decode(
            (await api.rest.git.getBlob({ ...target, file_sha: sha.parse(f.sha) })).data,
          );
        },
        async revision() {
          const { data } = await api.rest.git.getRef({ ...target, ref: 'heads/' + branch });
          requireThat(data.ref === 'refs/heads/' + branch);
          return sha.parse(data.object.sha);
        },
        async read(path, commit) {
          permit(blueprintPath(path));
          const item = (await tree(commit)).find((f) => f.path === path);
          permit(
            item?.type === 'blob' && item.mode === '100644' && item.size && item.size <= 35000,
          );
          return decode(
            (await api.rest.git.getBlob({ ...target, file_sha: sha.parse(item.sha) })).data,
          );
        },
        async publish(change) {
          validateChange(s, change);
          permit(ctx && token);
          const ref = async (name: string) => {
            const { data } = await api.rest.git.getRef({ ...target, ref: 'heads/' + name });
            requireThat(data.ref === 'refs/heads/' + name);
            return sha.parse(data.object.sha);
          };
          const base = await ref(branch);
          requireThat(!change.base || change.base === base);
          const verifyCommit = async (created: string) => {
            const { data } = await api.rest.repos.getCommit({ ...target, ref: created });
            requireThat(
              data.sha === created &&
                data.parents.length === 1 &&
                data.parents[0].sha === base &&
                data.files,
            );
            exactPaths(
              change,
              data.files.map((f) => f.filename),
            );
            for (const f of data.files) {
              requireThat(f.status === 'added');
              const blob = await api.rest.git.getBlob({ ...target, file_sha: sha.parse(f.sha) });
              requireThat(
                decode(blob.data) === change.files.find((p) => p.path === f.filename)?.content,
              );
            }
            requireThat((await ref(branch)) === base && (await ref(change.head)) === created);
          };
          const existing = await prior(ref(change.head));
          if (existing) {
            requireThat(change.base, 409, 'AlreadyExists');
            const { data: pulls } = await api.rest.pulls.list({
              ...target,
              head: owner + ':' + change.head,
              base: branch,
              state: 'open',
              per_page: 2,
            });
            const p = pulls[0];
            requireThat(
              pulls.length === 1 &&
                p.head.sha === existing &&
                p.head.ref === change.head &&
                p.head.repo?.full_name === project &&
                p.base.sha === base &&
                p.base.ref === branch &&
                p.base.repo.full_name === project &&
                p.title === change.title &&
                p.body === change.description &&
                p.state === 'open' &&
                !p.auto_merge,
              409,
              'AlreadyExists',
            );
            await verifyCommit(existing);
            return reviewLink(p.html_url, root + '/pull/');
          }
          const entries = await tree(base);
          requireThat(
            !entries.some((f) => f.path && change.reserved.includes(f.path)),
            409,
            'AlreadyExists',
          );
          // The upstream PR plugin can fork or force-PATCH an orphan branch
          // even with update=false. Fail closed on either path, including races.
          let created: string | undefined;
          api.hook.before('request', async (o) => {
            permit(!ctx.signal?.aborted && o.baseUrl === baseUrl);
            if (o.url === '/graphql' || o.url === 'https://' + host + '/api/graphql') {
              permit(
                o.method === 'POST' &&
                  String(o.query).includes('query getPullRequestsForBranch') &&
                  !String(o.query).includes('mutation'),
              );
              return;
            }
            permit(
              o.owner === owner &&
                o.repo === repo &&
                (o.method === 'GET' ||
                  (o.method === 'POST' &&
                    [
                      '/repos/{owner}/{repo}/git/blobs',
                      '/repos/{owner}/{repo}/git/trees',
                      '/repos/{owner}/{repo}/git/commits',
                      '/repos/{owner}/{repo}/git/refs',
                      '/repos/{owner}/{repo}/pulls',
                    ].includes(o.url))),
            );
            if (o.url.endsWith('/git/refs')) permit(o.ref === 'refs/heads/' + change.head);
            if (o.url.endsWith('/pulls')) {
              permit(created && o.head === owner + ':' + change.head && o.base === branch);
              await verifyCommit(created);
            }
          });
          api.hook.after('request', (result, o) => {
            if (o.url.endsWith('/git/refs')) {
              const response = z
                .object({ ref: z.string(), object: z.object({ sha }) })
                .parse(result.data);
              requireThat(response.ref === o.ref && response.object.sha === o.sha);
              created = response.object.sha;
            }
            if (o.url === '/repos/{owner}/{repo}/commits')
              requireThat(z.array(z.object({ sha })).parse(result.data)[0]?.sha === base);
          });
          const action = createPublishGithubPullRequestAction({
            integrations,
            config,
            clientFactory: async () => api,
          });
          const { context, outputs } = await isolated(ctx, change);
          await action.handler({
            ...context,
            checkpoint: async ({ fn }) => fn(),
            input: {
              repoUrl,
              branchName: change.head,
              targetBranchName: branch,
              title: change.title,
              description: change.description,
              commitMessage: change.title,
              update: false,
              forceFork: false,
              createWhenEmpty: false,
            },
          });
          permit(outputs.get('targetBranchName') === branch);
          return reviewLink(outputs.get('remoteUrl'), root + '/pull/');
        },
      };
    }
    supported(provider === 'gitlab');
    const gl = integrations.gitlab.byHost(host)?.config;
    permit(
      gl?.token && gl.baseUrl === 'https://' + host && gl.apiBaseUrl === gl.baseUrl + '/api/v4',
    );
    const api = new Gitlab({ host: gl.baseUrl, token: gl.token });
    const ref = async (name: string) => {
      const r = await api.Branches.show(project, name);
      requireThat(r.name === name);
      return sha.parse(r.commit.id);
    };
    return {
      async resolveRelease(repository, release) {
        const u = new URL(repository);
        permit(u.origin === 'https://' + host && u.protocol === 'https:');
        const tag = await api.Tags.show(u.pathname.slice(1), release);
        requireThat(tag.name === release);
        return sha.parse(tag.commit.id);
      },
      async verify(r, merged) {
        const mr = await api.MergeRequests.show(project, r.number);
        return (
          mr.iid === r.number &&
          mr.state === 'merged' &&
          mr.merge_commit_sha === merged &&
          mr.sha === r.head &&
          mr.target_branch === branch &&
          Number.isSafeInteger(mr.target_project_id) &&
          mr.target_project_id > 0 &&
          mr.target_project_id === mr.source_project_id &&
          mr.description?.includes('. Task ' + r.task + '. Review target') === true &&
          mr.web_url === root + '/-/merge_requests/' + r.number
        );
      },
      async manifest(name, commit) {
        const path = manifestPath(name),
          f = await api.RepositoryFiles.show(project, path, sha.parse(commit));
        permit(
          f.file_path === path && f.commit_id === commit && f.size <= 35000 && !f.execute_filemode,
        );
        return decode(f);
      },
      revision: () => ref(branch),
      async read(path, commit) {
        permit(blueprintPath(path));
        const file = await api.RepositoryFiles.show(project, path, sha.parse(commit));
        permit(file.file_path === path && file.commit_id === commit && file.size <= 35000);
        return decode(file);
      },
      async publish(change) {
        validateChange(s, change);
        permit(ctx);
        const base = await ref(branch);
        requireThat(!change.base || change.base === base);
        const verifyCommit = async (created: string) => {
          const commit = await api.Commits.show(project, created);
          requireThat(
            commit.id === created &&
              commit.parent_ids?.length === 1 &&
              commit.parent_ids[0] === base,
          );
          const diff = await api.Commits.showDiff(project, created);
          exactPaths(
            change,
            diff.map((f) => f.new_path),
          );
          for (const f of diff) {
            requireThat(f.new_file && !f.renamed_file && !f.deleted_file && f.b_mode === '100644');
            const file = z
              .object({
                commit_id: sha,
                file_path: z.string(),
                content: z.string(),
                encoding: z.string(),
              })
              .parse(await api.RepositoryFiles.show(project, f.new_path, created));
            requireThat(
              file.commit_id === created &&
                file.file_path === f.new_path &&
                decode(file) === change.files.find((p) => p.path === f.new_path)?.content,
            );
          }
          requireThat((await ref(branch)) === base && (await ref(change.head)) === created);
        };
        const existing = await prior(ref(change.head));
        if (existing) {
          requireThat(change.base, 409, 'AlreadyExists');
          const matches = await api.MergeRequests.all({
            projectId: project,
            sourceBranch: change.head,
            targetBranch: branch,
            state: 'opened',
            perPage: 2,
            maxPages: 1,
          });
          const mr = matches[0];
          requireThat(
            matches.length === 1 &&
              mr.sha === existing &&
              mr.source_branch === change.head &&
              mr.target_branch === branch &&
              Number.isSafeInteger(mr.target_project_id) &&
              mr.target_project_id > 0 &&
              mr.source_project_id === mr.target_project_id &&
              mr.state === 'opened' &&
              !mr.merge_when_pipeline_succeeds &&
              mr.title === change.title &&
              mr.description === change.description,
            409,
            'AlreadyExists',
          );
          await verifyCommit(existing);
          return reviewLink(mr.web_url, root + '/-/merge_requests/');
        }
        for (const path of change.reserved)
          await absent(api.RepositoryFiles.show(project, path, base));
        const action = createPublishGitlabMergeRequestAction({ integrations });
        const { context, outputs } = await isolated(ctx, change);
        let verified = false,
          created: string | undefined;
        await action.handler({
          ...context,
          async checkpoint({ key, fn }) {
            permit(!ctx.signal?.aborted);
            if (key === 'commit.to.' + project + '.' + change.head) {
              requireThat((await ref(change.head)) === base);
              const result = await fn();
              created = sha.parse(result);
              return result;
            } else if (key === 'create.mr.' + project + '.' + change.head) {
              permit(created);
              await verifyCommit(created);
              verified = true;
            } else
              permit(
                key === 'ensure.branch.' + project + '.' + change.head ||
                  (verified && key === 'create.mr.assign.reviewers.' + project + '.' + change.head),
              );
            return fn();
          },
          input: {
            repoUrl,
            branchName: change.head,
            targetBranchName: branch,
            title: change.title,
            description: change.description,
            commitAction: 'create',
            autoMerge: false,
            removeSourceBranch: false,
          },
        });
        permit(verified && outputs.get('targetBranchName') === branch);
        return reviewLink(outputs.get('mergeRequestUrl'), root + '/-/merge_requests/');
      },
    };
  };
}
