// Run inside the disposable package host prepared by int087.sh.
const assert = require('node:assert/strict');
const { readFileSync, realpathSync } = require('node:fs');
const { parse } = require('yaml');
const { createBackend } = require('@backstage/backend-defaults');
const { mockServices } = require('@backstage/backend-test-utils');
const backend = '@iacstack/backstage-plugin-iacstack-backend';
const root = __dirname + '/node_modules/' + backend + '/dist/';
assert.equal(realpathSync(require.resolve(backend)), root + 'index.js');
const plugin = require(backend).default;
const { libraries } = require(root + 'libraries.js');
const { isNative } = require(root + 'access.js');
async function main() {
  for (const version of ['v0.8.5', 'v0.8.7', 'v0.8.6', 'v0.8.70', 'v0.8.7-rc1', 'latest']) {
    const ok = ['v0.8.5', 'v0.8.7'].includes(version);
    const data = parse(readFileSync('examples/golden-path-085/app-config.yaml', 'utf8'));
    data.iacstack.catalogs[0].destinations[0].nativeRuntime.version = version;
    assert.equal(isNative(version), ok);
    for (const engine of ['argo', 'tekton'])
      for (const delivery of ['git', 'kubernetesIntent']) {
        const catalogs = structuredClone(data.iacstack.catalogs),
          c = catalogs[0],
          d = c.destinations[0];
        d.nativeRuntime.engines = [engine];
        if (delivery !== 'git') {
          for (const key of ['host', 'owner', 'repository', 'provider', 'branch']) delete d[key];
          d.delivery = delivery;
          d.policy = {
            exclusive: true,
            admissionVerified: true,
            review: 'preapproved',
            expires: '2099-01-01T00:00:00Z',
            revision: '1'.repeat(64),
          };
          Object.assign(c.grants[1], {
            id: 'team',
            history: { own: true, group: false, direct: ['sandbox'] },
          });
        }
        assert.equal(libraries.safeParse(catalogs).success, ok);
        console.log('PASS schema', version, engine, delivery, ok ? 'accepted' : 'rejected');
      }
    if (!ok && version !== 'v0.8.6') continue;
    const baseUrl = 'http://127.0.0.1:7007';
    data.iacstack.requests = { tenant: 'lab', writesEnabled: false, replayDays: 90 };
    data.app = { baseUrl };
    data.backend = {
      baseUrl,
      listen: { host: '127.0.0.1', port: 0 },
      database: { client: 'better-sqlite3', connection: { directory: __dirname + '/db' } },
    };
    const app = createBackend();
    app.add(mockServices.rootConfig.factory({ data }));
    app.add(plugin);
    try {
      if (ok) await app.start();
      else await assert.rejects(app.start(), /Invalid option: expected one of/);
      console.log('PASS createBackend', version, ok ? 'started' : 'rejected');
    } finally {
      await app.stop();
    }
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
