// Offline experiment for the 0.5.0 frontend and the generated 1.58.0 app.
// Produce detached comparison files only. Neither input is an installation target.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ranges = {
  '@backstage/frontend-plugin-api': '^1.1.0',
  '@backstage/plugin-catalog-react': '^4.1.0',
};

export function propose(frontend, app) {
  assert.equal(frontend.name, '@iacstack/backstage-plugin-iacstack');
  assert.equal(frontend.version, '0.5.0');
  assert.equal(app.backstage.role, 'frontend');
  assert.equal(app.private, true);
  const plugin = structuredClone(frontend);
  const host = structuredClone(app);
  for (const name of ['react-router', 'react-router-dom']) {
    assert.equal(plugin.dependencies[name], undefined);
    assert.equal(plugin.peerDependencies[name], undefined);
  }
  for (const [name, range] of Object.entries(ranges)) {
    assert.equal(plugin.dependencies[name], range);
    assert.equal(plugin.peerDependencies[name], undefined);
    assert.equal(plugin.peerDependenciesMeta?.[name], undefined);
    assert.equal(plugin.optionalDependencies?.[name], undefined);
    assert.equal(host.optionalDependencies?.[name], undefined);
    assert.equal(host.devDependencies?.[name], undefined);
    if (Object.hasOwn(host.dependencies, name)) {
      assert.equal(host.dependencies[name], range);
    } else {
      host.dependencies[name] = range;
    }
    plugin.peerDependencies[name] = range;
    delete plugin.dependencies[name];
  }
  return { plugin, host };
}

if (import.meta.main) {
  const [frontend, app, out] = process.argv.slice(2);
  assert(frontend && app && out, 'Expected frontend manifest, app manifest and new output path');
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const result = propose(read(frontend), read(app));
  mkdirSync(out, { mode: 0o700 });
  for (const [key, data] of Object.entries(result)) {
    writeFileSync(join(out, key + '.package.json'), JSON.stringify(data, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  }
  console.error('Comparison only. Check host peer failures and security advisories separately.');
}
