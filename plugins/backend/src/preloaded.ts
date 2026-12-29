import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { z } from 'zod';
import { checkedJson, checkedYaml, pathFor, sha256, checkBinding } from './offering';
import { requireThat } from './contract';
import { permit } from './access';
import type { RepoScope, Review } from './scm';

// A single bounded document. No archive extraction, relative file lookups or SCM fallback.
export async function preloaded(s: RepoScope): Promise<Review> {
  const cfg = s.preloaded,
    registry = s.catalog?.registry;
  permit(cfg && registry && s.purpose === 'design' && Date.parse(cfg.expires) > Date.now());
  permit((await realpath(cfg.file)) === cfg.file);
  const fd = await open(cfg.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let bytes: string;
  try {
    const stat = await fd.stat();
    permit(stat.isFile() && stat.size <= 65536);
    bytes = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(await fd.readFile());
  } finally {
    await fd.close();
  }
  requireThat(sha256(bytes) === cfg.digest);
  const data = z
    .object({
      version: z.literal('catalog/v1'),
      revision: z.string().regex(/^[a-f0-9]{40}$/),
      files: z.record(z.string(), z.string()),
    })
    .strict()
    .parse(checkedJson(bytes));
  requireThat(Object.keys(data.files).length === registry.entries.length);
  const files = new Map(registry.entries.map((p) => [pathFor(p), p]));
  for (const [name, text] of Object.entries(data.files)) {
    const pin = files.get(name),
      def = checkedYaml(text);
    requireThat(pin && pathFor(def) === name && sha256(text) === pin.digest);
    if (def.kind === 'Offering') checkBinding(def, registry);
  }
  return {
    revision: async () => data.revision,
    read: async (name, rev) => {
      const pin = files.get(name);
      permit(pin && (pin.commit === rev || data.revision === rev));
      return data.files[name];
    },
    resolveRelease: async (repository, release) => {
      const pins = new Set(
        registry.bindings
          .filter((b) => b.repository === repository && b.release === release)
          .map((b) => b.revision),
      );
      requireThat(pins.size === 1);
      return [...pins][0];
    },
    publish: async () => {
      throw Error('Read only');
    },
  };
}
