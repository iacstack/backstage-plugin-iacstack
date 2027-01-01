import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { ConfigReader } from '@backstage/config';

test('both entry points load with every optional provider peer unavailable', async (t) => {
  // This test has a fresh module cache. The development workspace includes all peers.
  const pkg = JSON.parse(readFileSync('plugins/backend/package.json', 'utf8'));
  const peers = new Set(Object.keys(pkg.peerDependencies));
  for (const id of [
    'octokit',
    'octokit-plugin-create-pull-request',
    '@gitbeaker/rest',
    '@backstage/plugin-scaffolder-backend-module-github',
    '@backstage/plugin-scaffolder-backend-module-gitlab',
  ]) {
    assert(peers.has(id));
    assert.equal(pkg.dependencies[id], undefined);
    assert.equal(pkg.peerDependenciesMeta[id].optional, true);
  }
  const hook = registerHooks({
    resolve(name, context, next) {
      if (peers.has(name))
        throw Object.assign(Error('Provider peer unavailable'), { code: 'MODULE_NOT_FOUND' });
      return next(name, context);
    },
  });
  t.after(() => hook.deregister());
  const { createIacstackBackend } = await import('../plugins/backend/src/index');
  const { createScaffolderModule } = await import('../plugins/backend/src/scaffolder');
  assert.ok(createIacstackBackend({ readers: [] }));
  assert.ok(createScaffolderModule({ readers: [] }));
  const { repository } = await import('../plugins/backend/src/scm');
  const repo = repository(new ConfigReader({}));
  await assert.rejects(
    repo({
      catalog: {
        branch: 'main',
        owner: 'example',
        repository: 'infra',
        module: 'https://github.com/example/modules',
        templates: [],
      },
    }),
    /MissingProviderPeer/,
  );
});
