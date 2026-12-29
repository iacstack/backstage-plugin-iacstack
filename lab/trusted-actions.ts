import { createSpecializedBackend } from '@backstage/backend-app-api';
import { createBackendPlugin } from '@backstage/backend-plugin-api';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { mockServices } from '@backstage/backend-test-utils';
import {
  scaffolderActionsExtensionPoint,
  type TemplateAction,
} from '@backstage/plugin-scaffolder-node';
import scaffolder from '@iacstack/backstage-plugin-iacstack-backend/scaffolder';

import assert from 'node:assert/strict';
import type { Scope } from '../plugins/backend/src/access';
// Load the same package export registered in a Backstage host.
export async function trustedActions(scopes: Scope[], integrations: object) {
  const registry = new Map<string, TemplateAction>();
  const host = createBackendPlugin({
    pluginId: 'scaffolder',
    register(env) {
      env.registerExtensionPoint(scaffolderActionsExtensionPoint, {
        addActions(...actions) {
          for (const a of actions) registry.set(a.id, a);
        },
      });
      env.registerInit({ deps: {}, async init() {} });
    },
  });
  const backend = createSpecializedBackend({
    defaultServiceFactories: [
      mockServices.lifecycle.factory(),
      mockServices.rootLifecycle.factory(),
      mockServices.rootLogger.factory(),
      mockServices.logger.factory(),
      mockServices.auth.factory(),
      mockServices.discovery.factory(),
      mockServices.userInfo.factory(),
      mockServices.permissions.factory({ result: AuthorizeResult.ALLOW }),
      mockServices.rootConfig.factory({
        data: {
          integrations,
          permission: { enabled: true },
          iacstack: { scopes },
        },
      }),
    ],
  });
  backend.add(host);
  backend.add(scaffolder);
  await backend.start();

  assert.deepEqual([...registry.keys()].sort(), ['iacstack:golden', 'iacstack:propose']);
  console.log('Registered Scaffolder actions', Array.from(registry.keys()));
  return { registry, stop: () => backend.stop() };
}
