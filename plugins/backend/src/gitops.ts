import { z } from 'zod';
import { Scope, Call, Client, compatible, permit, supported, valid, resources } from './access';
import { apiVersion, Failure, label, hash } from './contract';
import type { Review } from './scm';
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
  permit(catalog?.templates.includes(product) && catalog && catalog.aliases && catalog.revision);
  const aliases = catalog.aliases;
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
        workflowRef: { name: aliases[kind] },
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
export async function propose(
  c: Client,
  product: Product,
  raw: unknown,
  task: string,
  scm: Review,
) {
  const { scope: s } = c,
    g = s.catalog;
  permit(c.allowed('template') && g);
  valid(/^[A-Za-z0-9_-]{1,128}$/.test(task));
  const files = manifests(s, product, raw);
  return openProposal(c, files, task, scm, 'template');
}
export async function openProposal(
  c: Client,
  files: { name: string; path: string; content: string }[],
  task: string,
  scm: Review,
  mode: 'design' | 'consume' | 'template',
  base?: string,
) {
  const s = c.scope,
    g = s.catalog;
  permit(g && c.allowed(mode));
  valid(/^[A-Za-z0-9_-]{1,128}$/.test(task));
  supported(await compatible(c));
  if (mode !== 'design')
    for (const f of files) await missing(c.call, c.base + resources.stack + '/' + f.name);
  return publishFiles(s, files, task, scm, mode, base);
}
export async function publishFiles(
  s: { cluster?: string; namespace?: string; team?: string; environment?: string; actor?: string },
  files: { name: string; path: string; content: string }[],
  task: string,
  scm: Review,
  mode: 'design' | 'consume' | 'template',
  base?: string,
) {
  valid(/^[A-Za-z0-9_-]{1,128}$/.test(task));
  const paths = files.map((f) => f.path);
  const head = 'iacstack/' + hash(mode === 'template' ? paths : paths.sort()).slice(0, 32);
  const reserved = new Set(paths);
  if (mode !== 'design')
    for (const path of paths)
      for (const ext of ['yaml', 'yml', 'json']) reserved.add(path.replace(/\.[a-z]+$/, '.' + ext));
  const title =
    mode === 'design'
      ? (files[0].path.startsWith('offerings/') ? 'Propose offering ' : 'Propose Golden Path ') +
        files[0].path
      : (
          'Request ' +
          files.map((f) => f.name).join(', ') +
          ' in ' +
          (s.environment ?? s.namespace)
        ).slice(0, 196);
  const url = await scm.publish({
    ...(base ? { base } : {}),
    files,
    head,
    title,
    reserved: [...reserved],
    description:
      'Requested through Backstage by ' +
      (s.actor ?? 'team ' + s.team) +
      '. Task ' +
      task +
      '. Review target and ownership before merging. Synchronization and execution are tracked separately.',
  });
  return {
    url,
    expected:
      mode === 'design'
        ? files[0].path
        : files.map((f) => s.cluster + '/' + s.namespace + '/' + f.name).join(', '),
  };
}
