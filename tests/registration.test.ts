import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpecializedBackend } from '@backstage/backend-app-api';
import { createBackendPlugin, createServiceFactory } from '@backstage/backend-plugin-api';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { mockServices } from '@backstage/backend-test-utils';
import { catalogServiceRef, type CatalogService } from '@backstage/plugin-catalog-node';
import { scaffolderActionsExtensionPoint } from '@backstage/plugin-scaffolder-node';
import { scaffolderAutocompleteExtensionPoint } from '@backstage/plugin-scaffolder-node/alpha';
import github from '@backstage/plugin-scaffolder-backend-module-github';
import gitlab from '@backstage/plugin-scaffolder-backend-module-gitlab';
import governed from '../plugins/backend/src/scaffolder';

// Inspect provider registration in a disposable host, separate from the governed template host.
test('installed modules register the reviewed PR and MR IDs in a Backstage extension point', async () => {
  const registered: string[] = [];
  const host = createBackendPlugin({
    pluginId: 'scaffolder',
    register(env) {
      env.registerExtensionPoint(scaffolderActionsExtensionPoint, {
        addActions(...actions) {
          registered.push(...actions.map((a) => a.id));
        },
      });
      env.registerExtensionPoint(scaffolderAutocompleteExtensionPoint, {
        addAutocompleteProvider() {},
      });
      env.registerInit({ deps: {}, async init() {} });
    },
  });
  const app = createSpecializedBackend({
    defaultServiceFactories: [
      mockServices.lifecycle.factory(),
      mockServices.rootLifecycle.factory(),
      mockServices.rootLogger.factory(),
      mockServices.logger.factory(),
      mockServices.auth.factory(),
      mockServices.discovery.factory(),
      mockServices.userInfo.factory(),
      mockServices.permissions.factory({ result: AuthorizeResult.DENY }),
      mockServices.rootConfig.factory({
        data: {
          iacstack: {
            scopes: [
              {
                cluster: 'east',
                namespace: 'demo',
                team: 'alpha',
                environment: 'sandbox',
                entities: [],
                api: 'https://cluster.example.org',
                grants: [],
                deployment: { namespace: 'platform', name: 'portal', version: 'v0.6.0' },
              },
            ],
          },
        },
      }),
      createServiceFactory({
        service: catalogServiceRef,
        deps: {},
        factory: () => {
          return {} as CatalogService;
        },
      }),
    ],
  });
  app.add(host);
  app.add(github);
  app.add(gitlab);
  app.add(governed);
  await app.start();
  assert.ok(!registered.includes('iacstack:intent'));
  try {
    for (const id of [
      'iacstack:golden',
      'iacstack:propose',
      'publish:github:pull-request',
      'publish:gitlab:merge-request',
    ]) {
      assert.equal(registered.filter((v) => v === id).length, 1, id);
    }
  } finally {
    await app.stop();
  }
});
