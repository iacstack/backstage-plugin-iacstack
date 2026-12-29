// Read-only migration rehearsal. Emits a private draft, never writes a repository.
import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { parse } from 'yaml';
import { libraries } from '../plugins/backend/src/libraries';
import { visible, libraryView } from '../plugins/backend/src/catalog';
import { checkedYaml, keyOf, pathFor, sha256 } from '../plugins/backend/src/offering';
import { audience } from '../plugins/backend/src/audience';
import { hash, requireThat } from '../plugins/backend/src/contract';

const [overlay, id, root] = process.argv.slice(2);
if (!overlay || !id || !root) throw Error('Expected overlay, catalog ID and reviewed checkout');
const c = libraries
  .parse(parse(readFileSync(overlay, 'utf8')).iacstack.catalogs)
  .find((x) => x.id === id);
requireThat(c && !c.reviewed && !c.audience && c.grants.every((g) => g.id));
requireThat(new Set(c.grants.map((g) => g.id)).size === c.grants.length);
const grants = c.grants.map((grant) => ({
  grant,
  pins: visible(libraryView({ config: c, grant, user: grant.subject })),
}));
const entries = c.registry.entries.map(({ kind, id, version, digest }) => {
  const pin = { kind, id, version, digest },
    path = resolve(root, pathFor(pin));
  requireThat(relative(resolve(root), path) === pathFor(pin));
  const bytes = readFileSync(path, 'utf8');
  requireThat(sha256(bytes) === digest);
  const def = checkedYaml(bytes);
  requireThat(keyOf(def) === keyOf(pin));
  const existing = grants.filter(({ pins }) =>
    pins.some((p) => p.digest === digest && keyOf(p) === keyOf(pin)),
  );
  const authors = existing.filter((g) => g.grant.mode === 'design').map((g) => g.grant.id!);
  const members = existing.flatMap(({ grant }) =>
    grant.destinations.map((destination) => ({ destination, grant: grant.id! })),
  );
  if (def.kind === 'Offering') return { pin, authors, direct: members };
  const composition = [...new Set(members.map((m) => m.destination))].flatMap((destination) =>
    def.stacks.map((n) => ({ destination, node: n.name, child: n.offering })),
  );
  return { pin, authors, pathAudience: members, composition };
});
const draft = audience.parse({ catalog: id, version: 'audience/v1', entries });
for (const d of c.destinations)
  if (d.nativeRuntime) {
    const { offerings, ...profile } = d.nativeRuntime;
    console.error('Existing approvals for review:', d.id, hash(profile), offerings.length);
  }
console.log(JSON.stringify(draft, null, 2));
