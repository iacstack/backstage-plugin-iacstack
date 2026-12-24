// Standalone local Scaffolder integration. Backstage test identities, fixture Catalog and in-memory SCM.
const assert = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path');
const dir = process.env.IACSTACK_LAB;
assert(dir && path.isAbsolute(dir));
const fromHost = require('node:module').createRequire(path.join(dir, 'host', 'package.json'));
const { createSpecializedBackend } = fromHost('@backstage/backend-app-api');
const alpha = fromHost('@backstage/backend-test-utils/alpha');
const { mockServices, mockCredentials } = fromHost('@backstage/backend-test-utils');
const { createServiceFactory, coreServices } = fromHost('@backstage/backend-plugin-api');
const { DefaultRootHttpRouter, createHttpServer, MiddlewareFactory } = fromHost(
  '@backstage/backend-defaults/rootHttpRouter',
);
const { catalogServiceRef } = fromHost('@backstage/plugin-catalog-node');
const { AuthorizeResult } = fromHost('@backstage/plugin-permission-common');
const { parse } = require('yaml');
const root = path.resolve(__dirname, '..') + '/';
const read = (p) => fs.readFileSync(p, 'utf8').trim();
const registry = parse(read(root + 'examples/catalog/registry.yaml'));
const template = parse(read(root + 'examples/golden.yaml'));
template.metadata.namespace = 'default';
template.metadata.annotations = { 'backstage.io/managed-by-location': 'file:examples/golden.yaml' };
const actor = 'user:default/alpha';
const catalog = {
  host: 'github.com',
  provider: 'github',
  owner: 'platform',
  repository: 'gitops',
  branch: 'trunk',
  module: registry.bindings[0].repository,
  registry,
};
const target = { cluster: 'east', namespace: 'day2-operations' };
const scopes = [
  {
    ...target,
    team: 'alpha',
    environment: 'sandbox',
    api: read(path.join(dir, 'east.url')),
    caFile: path.join(dir, 'east.ca'),
    entities: [],
    deployment: {
      namespace: 'platform',
      name: 'portal',
      version: 'v0.6.0',
      image: read(path.join(dir, 'east.image')),
    },
    sourceHosts: [catalog.host],
    catalog,
    grants: [
      {
        user: actor,
        tokenFile: path.join(dir, 'east-alpha.token'),
        identity: 'system:serviceaccount:day2-operations:portal-alpha',
        actions: ['fleet', 'consume'],
      },
    ],
  },
];
assert(/^https:\/\/127\.0\.0\.1:\d+$/.test(scopes[0].api));
const { transport } = require('./scm-transport.ts');
async function main() {
  const net = transport('platform/gitops', 'trunk', registry.entries[0].commit, 'github');
  for (const p of registry.entries) {
    const file =
      (p.kind === 'Offering' ? 'offerings' : 'blueprints') + '/' + p.id + '/' + p.version + '.yaml';
    net.files.set(file, fs.readFileSync(root + 'examples/catalog/' + file, 'utf8'));
  }
  let server;
  const backend = createSpecializedBackend({
    defaultServiceFactories: [
      ...[
        'auth',
        'auditor',
        'cache',
        'database',
        'httpAuth',
        'httpRouter',
        'lifecycle',
        'logger',
        'permissionsRegistry',
        'rootHealth',
        'rootLifecycle',
        'rootLogger',
        'scheduler',
        'userInfo',
        'urlReader',
        'events',
      ].map((k) => mockServices[k].factory()),
      ...[
        'actionsRegistryServiceMock',
        'actionsServiceMock',
        'metricsServiceMock',
        'tracingServiceMock',
      ].map((k) => alpha[k].factory()),
      // The generic test backend listens on every interface. Restrict this
      // temporary host before registering the synthetic principals.
      mockServices.discovery.factory(),
      createServiceFactory({
        service: coreServices.rootHttpRouter,
        deps: {
          config: coreServices.rootConfig,
          lifecycle: coreServices.rootLifecycle,
          logger: coreServices.rootLogger,
        },
        async factory({ config, lifecycle, logger }) {
          const app = fromHost('express')();
          server = await createHttpServer(
            app,
            { listen: { host: '127.0.0.1', port: 0 } },
            { logger },
          );
          const router = DefaultRootHttpRouter.create({ server, lifecycle, logger });
          const middleware = MiddlewareFactory.create({ config, logger });
          app.use(router.handler(), middleware.notFound(), middleware.error());
          lifecycle.addShutdownHook(() => server.stop(), { logger });
          await server.start();
          return router;
        },
      }),
      mockServices.rootConfig.factory({
        data: {
          backend: {
            baseUrl: 'http://127.0.0.1:0',
            listen: { host: '127.0.0.1', port: 0 },
            database: { client: 'better-sqlite3', connection: ':memory:' },
          },
          app: { baseUrl: 'http://127.0.0.1' },
          integrations: net.config.get('integrations'),
          permission: { enabled: true },
          iacstack: { scopes },
        },
      }),
      mockServices.permissions.factory({ result: AuthorizeResult.ALLOW }),
      createServiceFactory({
        service: catalogServiceRef,
        deps: {},
        factory: () => ({
          getEntityByRef: async (ref) =>
            ref === 'template:default/iacstack-golden' || ref?.kind?.toLowerCase() === 'template'
              ? template
              : undefined,
          getEntitiesByRefs: async () => ({ items: [template] }),
          getEntities: async () => ({ items: [template] }),
        }),
      }),
    ],
  });
  for (const packageName of [
    '@backstage/plugin-scaffolder-backend',
    '@iacstack/backstage-plugin-iacstack-backend/scaffolder',
    '@iacstack/backstage-plugin-iacstack-backend',
  ])
    backend.add(fromHost(packageName).default);
  await backend.start();
  try {
    const port = server.address().port;
    assert.equal(server.address().address, '127.0.0.1');
    for (const authorization of [
      mockCredentials.service.header(),
      mockCredentials.user.header('user:default/guest'),
      mockCredentials.user.header('user:default/outsider'),
    ]) {
      const denied = await fetch('http://127.0.0.1:' + port + '/api/iacstack/v1/fleet', {
        headers: { authorization },
      });
      assert([401, 403].includes(denied.status), 'Unexpected identity result ' + denied.status);
      assert(!/portal-alpha|day2-operations|simulated-transport-only/.test(await denied.text()));
    }
    console.log(
      'PASS service, guest and unmapped principals denied at the installed HTTP entry point',
    );
    const request = async (route, data, user = actor) => {
      const res = await fetch('http://127.0.0.1:' + port + '/api/' + route, {
        method: data ? 'POST' : 'GET',
        headers: {
          Authorization: mockCredentials.user.header(user),
          'Content-Type': 'application/json',
          'X-Iacstack-Action': 'confirm',
        },
        body: data ? JSON.stringify(data) : undefined,
      });
      const obj = await res.json();
      if (!res.ok)
        throw Error(
          'HTTP ' +
            res.status +
            ' ' +
            route +
            ' ' +
            String(obj.error?.message || obj.error || '').slice(0, 125),
        );
      return obj;
    };
    const { kind, id, version, digest } = registry.entries.find((x) => x.id === 'linux-web-server');
    const payload = {
      ...target,
      mode: 'consume',
      service: 'queue-lab',
      ref: { kind, id, version, digest },
      values: { 'shared.hostname': 'queue-host' },
    };
    const p = await request('iacstack/v1/catalog/preview', payload);
    assert.equal(p.files.length, 3);
    console.log('PASS installed backend preview, 3 files');
    const enqueue = async (user, stamp, expected) => {
      const task = await request(
        'scaffolder/v2/tasks',
        {
          templateRef: 'template:default/iacstack-golden',
          values: { payload: JSON.stringify(payload), stamp },
        },
        user,
      );
      assert(task.id);
      for (let i = 0; i < 80; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const result = await request('scaffolder/v2/tasks/' + task.id, undefined, user);
        if (['completed', 'failed', 'cancelled'].includes(result.status)) {
          console.log('TASK', task.id, result.status, 'receipts', net.receipts.length);
          assert.equal(result.status, expected);
          assert(!/simulated-transport-only|Bearer |ghp_|eyJhb/.test(JSON.stringify(result)));
          return;
        }
      }
      throw Error('task timeout');
    };
    await enqueue('user:default/outsider', p.stamp, 'failed');
    await enqueue(actor, '0'.repeat(64), 'failed');
    assert.equal(net.writes.length, 0);
    await enqueue(actor, p.stamp, 'completed');
    assert.equal(net.receipts.length, 1);
    assert.deepEqual(
      net.receipts[0].files.map((x) => [x.path, x.content]).sort(),
      p.files.map((x) => [x.path, x.content]).sort(),
    );
    await enqueue(actor, p.stamp, 'failed'); // Same files but a different task cannot claim the existing review.
    assert.equal(net.receipts.length, 1);
    console.log('PASS official task queue and worker rechecked initiator and stamp, exact output');
  } finally {
    await backend.stop();
    net.stop();
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(
      String(e.message).slice(0, 260),
      e.stack?.split('\n').slice(1, 3).join(' ').slice(0, 280),
    );
    process.exit(1);
  });
