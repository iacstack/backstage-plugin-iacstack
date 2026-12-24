import { z } from 'zod';
import {
  Scope,
  Call,
  Client,
  compatible,
  connection,
  permit,
  supported,
  valid,
  resources,
} from './access';
import { apiVersion, Failure, label, hash } from './contract';
import { DefaultGithubCredentialsProvider, ScmIntegrations } from '@backstage/integration';
import type { Config } from '@backstage/config';
export const order = z
  .object({
    name: label.refine((v) => v.length <= 43),
    environment: label,
    size: z.enum(['small', 'medium']),
  })
  .strict();
export type Order = z.infer<typeof order>;
export type Product = 'instance' | 'environment';
const graph = {
  network: [],
  ec2: ['network'],
  database: ['network'],
  ansible: ['ec2', 'database'],
} as const;
export function manifests(scope: Scope, product: Product, raw: unknown) {
  const params = order.parse(raw),
    catalog = scope.catalog;
  permit(catalog?.templates.includes(product) && catalog);
  permit(params.environment === scope.environment);
  const parts: (keyof typeof graph)[] =
    product === 'instance' ? ['ec2'] : ['network', 'ec2', 'database', 'ansible'];
  return parts.map((kind) => {
    const name = label.parse(params.name + '-' + kind);
    const dependencies =
      product === 'environment'
        ? graph[kind].map((part) => ({ name: params.name + '-' + part }))
        : [];
    const manifest = {
      apiVersion,
      kind: 'IaCStack',
      metadata: {
        name,
        namespace: scope.namespace,
        labels: {
          'iacstack.io/service': params.name,
          'iacstack.io/team': scope.team,
          'iacstack.io/environment': scope.environment,
        },
      },
      spec: {
        sourceRef: {
          repository: catalog.module,
          path: 'modules/' + kind,
          version: catalog.revision,
        },
        workflowRef: { name: catalog.aliases[kind] },
        lifecycle: { deletionPolicy: 'Retain' },
        inputs: {
          service: params.name,
          size: params.size,
          environment: scope.environment,
          owner: scope.team,
        },
        ...(dependencies.length ? { dependsOn: dependencies } : {}),
      },
    };
    return {
      name,
      path: ['infra', scope.cluster, scope.namespace, name + '.json'].join('/'),
      content: JSON.stringify(manifest, null, 2) + '\n',
    };
  });
}
async function missing(call: Call, path: string) {
  try {
    await call(path);
  } catch (e) {
    if (e instanceof Failure && e.status === 404) return;
    throw e;
  }
  throw new Failure(409, 'AlreadyExists');
}
const sha = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/) });
export async function propose(
  c: Client,
  product: Product,
  raw: unknown,
  task: string,
  github: Call,
) {
  const { scope: s } = c,
    g = s.catalog;
  permit(c.allowed('template') && g);
  valid(/^[A-Za-z0-9_-]{1,128}$/.test(task));
  const files = manifests(s, product, raw);
  return openProposal(c, files, task, github, 'template');
}
export async function openProposal(
  c: Client,
  files: { name: string; path: string; content: string }[],
  task: string,
  github: Call,
  mode: 'design' | 'consume' | 'template',
) {
  const s = c.scope,
    g = s.catalog;
  permit(g && c.allowed(mode));
  valid(/^[A-Za-z0-9_-]{1,128}$/.test(task));
  supported(await compatible(c));
  if (mode !== 'design')
    for (const f of files) await missing(c.call, c.base + resources.stack + '/' + f.name);
  const base = '/repos/' + g.owner + '/' + g.repository;
  const ref = z.object({ object: sha }).parse(await github(base + '/git/ref/heads/' + g.branch));
  const paths = files.map((f) => f.path);
  const head = 'iacstack/' + hash(mode === 'template' ? paths : paths.sort()).slice(0, 32);
  await missing(github, base + '/git/ref/heads/' + head);
  for (const f of files) {
    await missing(github, base + '/contents/' + f.path + '?ref=' + ref.object.sha);
    if (mode !== 'design')
      for (const ext of ['yaml', 'yml', 'json']) {
        const alt = f.path.replace(/\.[a-z]+$/, '.' + ext);
        if (alt !== f.path)
          await missing(github, base + '/contents/' + alt + '?ref=' + ref.object.sha);
      }
  }
  const commit = z
    .object({ tree: sha })
    .parse(await github(base + '/git/commits/' + ref.object.sha));
  const title =
    mode === 'design'
      ? 'Propose Golden Path ' + files[0].path
      : ('Request ' + files.map((f) => f.name).join(', ') + ' in ' + s.environment).slice(0, 196);
  const tree = sha.parse(
    await github(base + '/git/trees', 'POST', {
      base_tree: commit.tree.sha,
      tree: files.map(({ path, content }) => ({ path, content, type: 'blob', mode: '100644' })),
    }),
  );
  const change = sha.parse(
    await github(base + '/git/commits', 'POST', {
      message: title + '\n\nBackstage task ' + task,
      parents: [ref.object.sha],
      tree: tree.sha,
    }),
  );
  await github(base + '/git/refs', 'POST', { ref: 'refs/heads/' + head, sha: change.sha });
  const pr = z.object({ number: z.number().positive().int() }).parse(
    await github(base + '/pulls', 'POST', {
      head,
      base: g.branch,
      title,
      body:
        'Requested through Backstage by team ' +
        s.team +
        '. Task ' +
        task +
        '. Review target and ownership before merging. Synchronization and execution are tracked separately.',
    }),
  );
  return {
    url: 'https://github.com/' + g.owner + '/' + g.repository + '/pull/' + pr.number,
    expected:
      mode === 'design'
        ? files[0].path
        : files.map((f) => s.cluster + '/' + s.namespace + '/' + f.name).join(', '),
  };
}
export function scm(token: string) {
  return connection('https://api.github.com', token);
}
export type Repository = (s: Scope) => Promise<Call>;
export function repository(config: Config): Repository {
  const provider = DefaultGithubCredentialsProvider.fromIntegrations(
    ScmIntegrations.fromConfig(config),
  );
  return async (s) => {
    const g = s.catalog;
    permit(g);
    const { token } = await provider.getCredentials({
      url: 'https://github.com/' + g.owner + '/' + g.repository,
    });
    permit(token);
    return scm(token);
  };
}
