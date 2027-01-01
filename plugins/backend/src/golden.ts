import { z } from 'zod';
import { Access, Client, client, compatible, permit, supported } from './access';
import { digest, hash, requireThat } from './contract';
import {
  GoldenInput,
  goldenInput,
  goldenRef,
  inspectBlueprint,
  parseBlueprint,
  pathOf,
  proposal,
} from './blueprint';
import { openProposal } from './gitops';
import { submitCatalog } from './catalog';
import { Repository, Review, unavailable } from './scm';

export function offer(a: Access) {
  const g = a.scope.catalog,
    config = g?.golden;
  if (!g || (!config && !g.registry)) return;
  const mode = a.allowed('design') ? 'design' : a.allowed('consume') ? 'consume' : undefined;
  if (!mode) return;
  return {
    mode,
    unavailable: unavailable(g),
    repository: (g.host ?? 'github.com') + '/' + g.owner + '/' + g.repository,
    branch: g.branch,
    registry: g.registry ? true : undefined,
    types: mode === 'design' ? config?.types : undefined,
    published:
      mode === 'consume'
        ? config?.published.map(({ name, version }) => ({ name, version }))
        : undefined,
  };
}

export async function published(a: Access, raw: unknown, scm: Pick<Review, 'read'>) {
  const ref = goldenRef.parse(raw),
    g = a.scope.catalog;
  const pin = g?.golden?.published.find((p) => p.name === ref.name && p.version === ref.version);
  permit(a.allowed('consume') && pin && g);
  const path = pathOf(ref);
  const def = parseBlueprint(await scm.read(path, pin.commit));
  requireThat(def.name === ref.name && def.version === ref.version);
  return def;
}
export async function form(a: Access, raw: unknown, repo: Repository) {
  permit(a.allowed('consume') && a.scope.catalog?.golden);
  return inspectBlueprint(a.scope, await published(a, raw, await repo(a.scope)));
}
export function destination(scopes: Access[], input: GoldenInput) {
  const a = scopes.find(
    (d) => d.scope.cluster === input.cluster && d.scope.namespace === input.namespace,
  );
  permit(a && a.allowed(input.mode) && a.scope.catalog?.golden);
  return a;
}
export async function preview(
  c: Client,
  input: GoldenInput,
  scm: Pick<Review, 'read' | 'revision'>,
) {
  permit(c.allowed(input.mode) && c.scope.catalog?.golden);
  supported(await compatible(c));
  const b =
    input.mode === 'consume'
      ? await published(c, { name: input.name, version: input.version }, scm)
      : undefined;
  const current = proposal(c.scope, input, b);
  if (!c.scope.catalog.publishing) return current;
  supported(scm.revision);
  const revision = await scm.revision();
  return { ...current, revision, stamp: hash([current.stamp, revision]) };
}
export const submission = z.object({ payload: goldenInput, stamp: digest }).strict();
export async function proposeGolden(
  scopes: Access[],
  raw: unknown,
  task: string,
  repo: Repository,
) {
  const legacy = submission.safeParse(raw);
  if (!legacy.success) return submitCatalog(scopes, raw, task, repo);
  const { payload, stamp } = legacy.data;
  const c = await client(destination(scopes, payload));
  const scm = await repo(c.scope);
  const current = await preview(c, payload, scm);
  requireThat(current.stamp === stamp);
  return openProposal(
    c,
    current.files,
    task,
    scm,
    payload.mode,
    'revision' in current ? current.revision : undefined,
  );
}
