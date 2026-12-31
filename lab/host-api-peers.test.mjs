import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { propose } from './host-api-peers.mjs';

const frontend = JSON.parse(
  readFileSync(new URL('../plugins/frontend/package.json', import.meta.url)),
);
const api = '@backstage/frontend-plugin-api';
const catalog = '@backstage/plugin-catalog-react';
const app = {
  private: true,
  backstage: { role: 'frontend' },
  dependencies: { [api]: '^1.1.0', 'react-router-dom': 'host-owned' },
};

test('only the two API declarations move and the host retains its router', () => {
  const { plugin, host } = propose(frontend, app);
  assert.deepEqual(host, { ...app, dependencies: { ...app.dependencies, [catalog]: '^4.1.0' } });
  assert.equal(app.dependencies[catalog], undefined);
  for (const name of [api, catalog]) {
    assert.equal(plugin.dependencies[name], undefined);
    assert.equal(plugin.peerDependencies[name], frontend.dependencies[name]);
    plugin.dependencies[name] = plugin.peerDependencies[name];
    delete plugin.peerDependencies[name];
  }
  assert.deepEqual(plugin, frontend);
});

test('an already bound host is unchanged and divergent requirements are never rewritten', () => {
  const { host } = propose(frontend, app);
  assert.deepEqual(propose(frontend, host).host, host);
  for (const name of [api, catalog]) {
    assert.throws(() => propose(frontend, { ...app, dependencies: { [name]: '*' } }));
    assert.throws(() =>
      propose({ ...frontend, peerDependenciesMeta: { [name]: { optional: true } } }, app),
    );
  }
});

test('rejects a router dependency or peer, including the earlier direct-peer proposal', () => {
  for (const section of ['dependencies', 'peerDependencies']) {
    for (const name of ['react-router', 'react-router-dom']) {
      assert.throws(() =>
        propose({ ...frontend, [section]: { ...frontend[section], [name]: '*' } }, app),
      );
    }
  }
});
