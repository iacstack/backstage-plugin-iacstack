// Optional host compatibility bindings. Provider peers are loaded per approved destination.
import type { Config } from '@backstage/config';
import { DefaultGithubCredentialsProvider, ScmIntegrations } from '@backstage/integration';
import { z } from 'zod';
import { permit, supported } from './access';
import { Failure, requireThat, label } from './contract';
import { sha256 } from './offering';
import { sha, type PublicationReceipt } from './publishing';
import {
  blueprintPath,
  validateChange,
  isolated,
  type Change,
  type Adapter,
  type Context,
  type RepoScope,
} from './scm';
function exactPaths(change: Change, paths: string[]) {
  const expected = new Set(change.files.map((f) => f.path));
  requireThat(paths.length === expected.size && paths.every((p) => expected.delete(p)));
}
function correlated(body: string | undefined | null, receipt: PublicationReceipt) {
  return (
    body?.includes('. Task ' + receipt.task + '. Review target') &&
    (!receipt.request || body.endsWith(' Request ' + receipt.request + '.'))
  );
}
function complete(paths: string[], files: { path: string }[]) {
  const actual = new Set(paths);
  requireThat(
    actual.size === paths.length &&
      paths.length === files.length &&
      files.every((f) => actual.delete(f.path)),
  );
}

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

function reviewLink(url: unknown, prefix: string) {
  permit(
    typeof url === 'string' &&
      url.startsWith(prefix) &&
      /^[1-9][0-9]*$/.test(url.slice(prefix.length)),
  );
  return url;
}

export function compatibleRepository(
  config: Config,
): (s: RepoScope, ctx?: Context) => Promise<Adapter> {
  const integrations = ScmIntegrations.fromConfig(config);
  const credentials = DefaultGithubCredentialsProvider.fromIntegrations(integrations);
  return async (s, ctx) => {
    const g = s.catalog;
    permit(g);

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
      const { Octokit } = await import('octokit');
      const { createPullRequest } = await import('octokit-plugin-create-pull-request');
      const { createPublishGithubPullRequestAction } =
        await import('@backstage/plugin-scaffolder-backend-module-github');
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
        async candidates(expected) {
          const { data } = await api.rest.pulls.list({
            ...target,
            head: owner + ':' + expected.branch,
            base: branch,
            state: 'all',
            per_page: 2,
          });
          return data.map((p) => p.number);
        },
        async observe(number, headBranch, files, expectedHead, receipt) {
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
          if (receipt) {
            requireThat(!p.auto_merge && correlated(p.body, receipt) && p.commits === 1);
            const { data: commit } = await api.rest.repos.getCommit({ ...target, ref: head });
            requireThat(
              commit.sha === head &&
                commit.parents.length === 1 &&
                commit.parents[0].sha === receipt.base &&
                commit.files &&
                commit.files.every((f) => f.status === 'added'),
            );
            complete(
              commit.files.map((f) => f.filename),
              files,
            );
          }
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
            if (receipt && commit !== head) {
              const { data: merge } = await api.rest.repos.getCommit({ ...target, ref: commit });
              requireThat(
                merge.sha === commit && merge.parents.length === 2 && merge.parents[1].sha === head,
              );
            }
            await verify(commit);
            return { proof, observation: { state: 'merged', url, mergedAt: p.merged_at, commit } };
          }
          requireThat(p.state === 'open' || p.state === 'closed');
          if (receipt && p.state === 'open') {
            const { data: r } = await api.rest.git.getRef({
              ...target,
              ref: 'heads/' + headBranch,
            });
            requireThat(r.ref === 'refs/heads/' + headBranch && r.object.sha === head);
          }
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
    const { Gitlab } = await import('@gitbeaker/rest');
    const { createPublishGitlabMergeRequestAction } =
      await import('@backstage/plugin-scaffolder-backend-module-gitlab');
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
      async candidates(expected) {
        const matches = await api.MergeRequests.all({
          projectId: project,
          sourceBranch: expected.branch,
          targetBranch: branch,
          scope: 'all',
          perPage: 2,
          maxPages: 1,
        });
        return matches.map((m) => m.iid);
      },
      async observe(number, headBranch, files, expectedHead, receipt) {
        permit(receipt && files.length > 0 && files.length <= 12);
        const mr = await api.MergeRequests.show(project, number);
        const head = sha.parse(mr.sha),
          url = mr.web_url;
        requireThat(
          mr.iid === number &&
            url === root + '/-/merge_requests/' + number &&
            mr.source_branch === headBranch &&
            mr.target_branch === branch &&
            Number.isSafeInteger(mr.target_project_id) &&
            mr.target_project_id > 0 &&
            mr.target_project_id === mr.source_project_id &&
            !mr.merge_when_pipeline_succeeds &&
            (!expectedHead || expectedHead === head) &&
            correlated(mr.description, receipt) &&
            mr.changes_count === String(files.length),
        );
        const commit = await api.Commits.show(project, head);
        requireThat(
          commit.id === head &&
            commit.parent_ids?.length === 1 &&
            commit.parent_ids[0] === receipt.base,
        );
        const diff = await api.Commits.showDiff(project, head);
        complete(
          diff.map((f) => f.new_path),
          files,
        );
        for (const f of diff)
          requireThat(
            f.new_file &&
              !f.renamed_file &&
              !f.deleted_file &&
              f.b_mode === '100644' &&
              !('collapsed' in f && f.collapsed) &&
              !('too_large' in f && f.too_large),
          );
        const verify = async (rev: string) => {
          for (const file of files) {
            const item = await api.RepositoryFiles.show(project, file.path, rev);
            requireThat(
              item.file_path === file.path &&
                item.commit_id === rev &&
                item.size <= 35000 &&
                item.execute_filemode === false &&
                sha256(decode(item)) === file.digest,
            );
          }
        };
        await verify(head);
        const proof = { number, head, branch: headBranch, files, createdAt: mr.created_at };
        if (mr.state === 'merged') {
          const revision = sha.parse(mr.merge_commit_sha);
          requireThat(mr.merged_at && !mr.squash_commit_sha);
          if (revision !== head) {
            const merged = await api.Commits.show(project, revision);
            requireThat(
              merged.id === revision &&
                merged.parent_ids?.length === 2 &&
                merged.parent_ids[1] === head,
            );
          }
          await verify(revision);
          return {
            proof,
            observation: { state: 'merged', url, commit: revision, mergedAt: mr.merged_at },
          };
        }
        requireThat(mr.state === 'closed' || mr.state === 'opened');
        if (mr.state === 'opened') requireThat((await ref(headBranch)) === head);
        return { proof, observation: { state: mr.state === 'opened' ? 'open' : 'closed', url } };
      },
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
        permit(
          file.file_path === path &&
            file.commit_id === commit &&
            file.size <= 35000 &&
            !file.execute_filemode,
        );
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
