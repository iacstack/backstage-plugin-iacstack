import { z } from 'zod';
import { Access, Call, Client, client, compatible, permit, supported } from './access';
import { digest, requireThat } from './contract';
import {
  GoldenInput,
  goldenInput,
  goldenRef,
  inspectBlueprint,
  parseBlueprint,
  pathOf,
  proposal,
} from './blueprint';
import { openProposal, Repository } from './gitops';

export function offer(a: Access) {
  const g = a.scope.catalog,
    config = g?.golden;
  if (!config || !g) return;
  const mode = a.allowed('design') ? 'design' : a.allowed('consume') ? 'consume' : undefined;
  if (!mode) return;
  return {
    mode,
    repository: g.owner + '/' + g.repository,
    branch: g.branch,
    types: mode === 'design' ? config.types : undefined,
    published:
      mode === 'consume'
        ? config.published.map(({ name, version }) => ({ name, version }))
        : undefined,
  };
}

export async function published(a: Access, raw: unknown, github: Call) {
  const ref = goldenRef.parse(raw),
    g = a.scope.catalog;
  const pin = g?.golden?.published.find((p) => p.name === ref.name && p.version === ref.version);
  permit(a.allowed('consume') && pin && g);
  const path = pathOf(ref);
  const file = z
    .object({
      type: z.literal('file'),
      path: z.literal(path),
      encoding: z.literal('base64'),
      content: z
        .string()
        .max(48000)
        .regex(/^[A-Za-z0-9+/=\n]+$/),
      submodule_git_url: z.never().optional(),
    })
    .parse(
      await github(
        '/repos/' + g.owner + '/' + g.repository + '/contents/' + path + '?ref=' + pin.commit,
      ),
    );
  const def = parseBlueprint(
    new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(file.content, 'base64')),
  );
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
export async function preview(c: Client, input: GoldenInput, github: Call) {
  permit(c.allowed(input.mode) && c.scope.catalog?.golden);
  supported(await compatible(c));
  const b =
    input.mode === 'consume'
      ? await published(c, { name: input.name, version: input.version }, github)
      : undefined;
  return proposal(c.scope, input, b);
}
export const submission = z.object({ payload: goldenInput, stamp: digest }).strict();
export async function proposeGolden(
  scopes: Access[],
  raw: unknown,
  task: string,
  repo: Repository,
) {
  const { payload, stamp } = submission.parse(raw);
  const c = await client(destination(scopes, payload));
  const github = await repo(c.scope);
  const current = await preview(c, payload, github);
  requireThat(current.stamp === stamp);
  return openProposal(c, current.files, task, github, payload.mode);
}
