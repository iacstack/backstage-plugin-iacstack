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
import { Failure, requireThat } from './contract';

type Catalog = NonNullable<Scope['catalog']>;
type Change = {
  files: { path: string; content: string }[];
  head: string;
  title: string;
  description: string;
  reserved: string[];
};
export type Review = {
  read(path: string, commit: string): Promise<string>;
  publish(change: Change): Promise<string>;
};
type Context = Pick<
  ActionContext<Record<string, never>>,
  'createTemporaryDirectory' | 'task' | 'getInitiatorCredentials' | 'signal' | 'isDryRun'
>;
export type Repository = (s: Scope, ctx?: Context) => Promise<Review>;

export function unavailable(g: Catalog) {
  if (g.provider === 'azure')
    return 'Azure DevOps unavailable. No reviewed PR action for existing repositories.';
  if (g.provider === 'bitbucketCloud' || g.provider === 'bitbucketServer')
    return 'Bitbucket unavailable. Existing source branches cannot be safely reused.';
  return undefined;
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
    const g = s.catalog;
    permit(g);
    supported(
      !unavailable(g) && !config.getOptionalBoolean('scaffolder.requireScmUserCredentials'),
    );
    const host = g.host ?? 'github.com',
      provider = g.provider ?? 'github';
    const { owner, repository: repo, branch } = g;
    const project = owner + '/' + repo;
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
        async read(path, commit) {
          const item = (await tree(commit)).find((f) => f.path === path);
          permit(
            item?.type === 'blob' && item.mode === '100644' && item.size && item.size <= 35000,
          );
          return decode(
            (await api.rest.git.getBlob({ ...target, file_sha: sha.parse(item.sha) })).data,
          );
        },
        async publish(change) {
          permit(ctx && token);
          const ref = (name: string) => api.rest.git.getRef({ ...target, ref: 'heads/' + name });
          const base = sha.parse((await ref(branch)).data.object.sha);
          await absent(ref(change.head));
          const entries = await tree(base);
          requireThat(
            !entries.some((f) => f.path && change.reserved.includes(f.path)),
            409,
            'AlreadyExists',
          );
          // The upstream PR plugin can fork or force-PATCH an orphan branch
          // even with update=false. Fail closed on either path, including races.
          api.hook.before('request', (o) => {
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
            if (o.url.endsWith('/pulls'))
              permit(o.head === owner + ':' + change.head && o.base === branch);
          });
          api.hook.after('request', (result, o) => {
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
    const ref = async (name: string) =>
      sha.parse((await api.Branches.show(project, name)).commit.id);
    return {
      async read(path, commit) {
        const file = await api.RepositoryFiles.show(project, path, sha.parse(commit));
        permit(file.file_path === path && file.commit_id === commit && file.size <= 35000);
        return decode(file);
      },
      async publish(change) {
        permit(ctx);
        const base = await ref(branch);
        await absent(ref(change.head));
        for (const path of change.reserved)
          await absent(api.RepositoryFiles.show(project, path, base));
        const action = createPublishGitlabMergeRequestAction({ integrations });
        const { context, outputs } = await isolated(ctx, change);
        let verified = false;
        await action.handler({
          ...context,
          async checkpoint({ key, fn }) {
            permit(!ctx.signal?.aborted);
            if (key === 'commit.to.' + project + '.' + change.head) {
              requireThat((await ref(change.head)) === base);
              verified = true;
            } else if (key.startsWith('create.mr.')) permit(verified);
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
