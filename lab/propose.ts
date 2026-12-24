/**
 * Opt-in maintainer exercise. Opens review-only sandbox PRs in the dedicated
 * lab branch of this repository. Never runs during install, demo or CI.
 */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { createSpecializedBackend } from '@backstage/backend-app-api';
import { createBackendPlugin } from '@backstage/backend-plugin-api';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import {
  scaffolderActionsExtensionPoint,
  type TemplateAction,
} from '@backstage/plugin-scaffolder-node';
import scaffolder from '@iacstack/backstage-plugin-iacstack-backend/scaffolder';
import { labConfig } from '../demo/lab';

export async function exercise(token: string, product: 'instance' | 'environment') {
  assert.ok(token);
  const scope = labConfig()[0];
  assert.ok(scope.catalog);
  scope.catalog = {
    ...scope.catalog,
    owner: 'iacstack',
    repository: 'backstage-plugin-iacstack',
    branch: 'lab-gitops-v1',
    module: 'https://github.com/iacstack/backstage-plugin-iacstack',
    revision: 'fb0aeeae07c927a66f3c948d83dcf71e348a285d',
  };
  const template = parse(readFileSync('examples/' + product + '.yaml', 'utf8'));
  const task = { id: randomUUID() };
  const input = {
    name: product === 'instance' ? 'lab-solo' : 'lab-composite',
    size: 'small',
    environment: 'sandbox',
  };
  let action: TemplateAction | undefined;
  const host = createBackendPlugin({
    pluginId: 'scaffolder',
    register(env) {
      env.registerExtensionPoint(scaffolderActionsExtensionPoint, {
        addActions(...actions) {
          action = actions.find((a) => a.id === template.spec.steps[0].action);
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
      mockServices.permissions.factory({ result: AuthorizeResult.ALLOW }),
      mockServices.rootConfig.factory({
        data: {
          integrations: { github: [{ host: 'github.com', token }] },
          permission: { enabled: true },
          iacstack: { scopes: [scope] },
        },
      }),
    ],
  });
  backend.add(host);
  backend.add(scaffolder);
  await backend.start();
  try {
    assert.ok(action);
    const invoke = (user: string) =>
      action!.handler({
        input,
        task,
        templateInfo: { entityRef: 'template:default/' + template.metadata.name },
        getInitiatorCredentials: async () => mockCredentials.user('user:default/' + user),
        output(key: string, value: string) {
          if (key === 'url' || key === 'expected') console.log(key, value);
        },
      } as Parameters<TemplateAction['handler']>[0]);
    await assert.rejects(invoke('beta'), /unavailable/);
    await invoke('alpha');
    console.log('Sandbox task', task.id);
  } finally {
    await backend.stop();
  }
}
