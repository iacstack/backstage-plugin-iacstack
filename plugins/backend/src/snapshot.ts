import { permit, supported } from './access';
import { audience } from './audience';
import { hash, requireThat } from './contract';
import { sourceOf, type LibraryAccess } from './libraries';
import {
  checkedJson,
  checkedYaml,
  checkBinding,
  registry,
  keyOf,
  pathFor,
  sha256,
  validateGraph,
  type Pin,
  type Offering,
  type Reference,
} from './offering';
import type { Repository } from './scm';

// One coherent snapshot per authorized request. Never mutate shared host config.
export async function snapshot(a: LibraryAccess, repo: Repository): Promise<LibraryAccess> {
  const c = a.config,
    trust = c.reviewed;
  if (!trust && !c.audience) return a;
  const scm = await repo(sourceOf(a));
  const nodes = new Map<string, { name: string; offering: Reference }[]>();
  if (!trust) {
    for (const pin of c.registry.entries.filter((e) => e.kind === 'GoldenPath')) {
      const text = await scm.read(pathFor(pin), pin.commit);
      const def = checkedYaml(text);
      requireThat(
        sha256(text) === pin.digest && keyOf(def) === keyOf(pin) && def.kind === 'GoldenPath',
      );
      nodes.set(pin.digest, def.stacks);
    }
    return { ...a, nodes };
  }
  supported(scm.snapshot && scm.revision);
  const revision = await scm.revision();
  const result = await scm.snapshot(revision, trust);
  const policy = audience.parse(checkedJson(result.policy));
  requireThat(policy.catalog === c.id);
  const entries: Pin[] = [];
  const modules = new Map<string, Offering>();
  const digests = new Map<string, string>();
  for (const { path, text, commit } of result.files) {
    const def = checkedYaml(text);
    requireThat(pathFor(def) === path);
    const { kind, id, version, title, description, technology, domain, category, owner, tags } =
      def;
    const digest = sha256(text);
    const pin: Pin = {
      kind,
      id,
      version,
      title,
      description,
      technology,
      domain,
      category,
      owner,
      tags,
      digest,
      commit,
    };
    if (def.kind === 'Offering') {
      checkBinding(def, c.registry);
      if ('wireProfile' in def) {
        supported(scm.resolveRelease);
        requireThat(
          (await scm.resolveRelease(def.source.repository, def.source.release)) ===
            def.source.revision,
        );
      }
      modules.set(keyOf(def), def);
      digests.set(keyOf(def), digest);
    } else {
      pin.requires = [...new Map(def.stacks.map((n) => [keyOf(n.offering), n.offering])).values()];
      nodes.set(digest, def.stacks);
    }
    entries.push(pin);
  }
  for (const file of result.files) {
    const def = checkedYaml(file.text);
    if (def.kind === 'GoldenPath') {
      requireThat(def.stacks.every((n) => digests.get(keyOf(n.offering)) === n.offering.digest));
      validateGraph(def, modules);
    }
  }
  const destinations = c.destinations.map((d) => {
    if (!d.delegatedRuntime) return d;
    const profile = hash(d.delegatedRuntime);
    const offerings = policy.runtimeApproval
      .filter((r) => r.destination === d.id && r.profile === profile)
      .map((r) => r.digest);
    return { ...d, nativeRuntime: { ...d.delegatedRuntime, offerings } };
  });
  requireThat((await scm.revision()) === revision);
  permit(a.grant.id);
  return {
    ...a,
    revision,
    nodes,
    config: {
      ...c,
      destinations,
      audience: policy,
      registry: registry.parse({ ...c.registry, entries }),
    },
  };
}
