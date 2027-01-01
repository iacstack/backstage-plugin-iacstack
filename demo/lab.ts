import { AuthorizeResult } from '@backstage/plugin-permission-common';
import express from 'express';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { coreServices, createServiceFactory } from '@backstage/backend-plugin-api';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSpecializedBackend } from '@backstage/backend-app-api';
import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import plugin from '@iacstack/backstage-plugin-iacstack-backend';
import { settings, controllerVersion } from '../plugins/backend/src/access';
export function labConfig() {
  const lab = process.env.IACSTACK_LAB;
  if (!lab) throw Error('Set IACSTACK_LAB to the dedicated lab directory');
  const namespace = 'day2-operations';
  return settings.parse(
    ['east', 'west'].map((cluster) => {
      const file = (ext: string) => resolve(lab, cluster + ext);
      const api = readFileSync(file('.url'), 'utf8').trim();
      if (!/^https:\/\/127\.0\.0\.1:\d+$/.test(api)) throw Error('Local Kind only');
      const team = cluster === 'east' ? 'alpha' : 'beta';
      const preview = cluster === 'west' && process.env.RETRY_LAB === '1';
      return {
        cluster,
        namespace,
        team,
        environment: cluster === 'east' ? 'sandbox' : 'dev',
        entities: ['system:default/' + team],
        api,
        ...(cluster === 'east' &&
        process.env.REVIEW_PORT &&
        /^\d{4,5}$/.test(process.env.REVIEW_PORT)
          ? {
              argo: 'https://127.0.0.1:' + process.env.REVIEW_PORT,
              argoCaFile: resolve(lab, 'argo.crt'),
              artifacts: ['review-summary'],
            }
          : {}),
        caFile: file('.ca'),
        workflowNamespaces: [namespace],
        publishedLogs: ['verify', 'preview'],
        catalog: {
          owner: 'example',
          repository: 'sandbox',
          branch: 'main',
          module: 'https://github.com/example/sandbox',
          revision: '441065d5efef9e6b9236f6c97954dec6258b4d0a',
          aliases: {
            network: 'preview-network',
            ec2: 'preview-ec2',
            database: 'preview-database',
            ansible: 'preview-ansible',
          },
          templates: ['instance', 'environment'],
        },
        deployment: {
          namespace: 'platform',
          name: 'portal',
          version: controllerVersion,
          image: readFileSync(file('.image'), 'utf8').trim(),
        },
        grants: [team, 'operator', ...(cluster === 'east' ? ['reviewer'] : [])].map((id) => ({
          user: 'user:default/' + id,
          identity: 'system:serviceaccount:' + namespace + ':portal-' + id,
          tokenFile: file('-' + id + '.token'),
          actions: [
            'fleet',
            'detail',
            'requests',
            'topology',
            ...(preview ? ['retry', ...(id === team ? ['execution'] : [])] : []),
            ...(id === team ? ['template'] : ['execution', 'history', 'logs']),
            ...(id === 'reviewer' ? ['review', 'artifact', 'decide'] : ['run', 'reconcile']),
          ],
          targets: [
            ...(preview
              ? ['retry-ui', 'retry-race', 'retry-followup'].map((name) => ({
                  name,
                  workflow: 'retry-preview',
                  authorizedRunner: controllerVersion,
                  values: { instance_id: ['local-a'] },
                }))
              : []),
            ...(id === 'reviewer'
              ? ['lab-review', 'lab-reject', 'lab-review-end', 'lab-reject-end'].map((name) => ({
                  name,
                  workflow: 'preview-review',
                  authorizedRunner: controllerVersion,
                  values: {},
                }))
              : []),
            {
              name: 'local-day2',
              workflow: 'local-day2',
              authorizedRunner: controllerVersion,
              values: { instance_id: ['local-a'], operation: ['install', 'verify'] },
            },
          ],
        })),
      };
    }),
  );
}
export async function startLab(scopes = labConfig()) {
  const audits: Record<string, unknown>[] = [];
  const app = express(),
    secret = randomUUID();
  app.use((req, res, next) => {
    if (req.get('X-Lab') !== secret) res.sendStatus(403);
    else next();
  });
  const http = createServiceFactory({
    service: coreServices.httpRouter,
    deps: {},
    factory: () => ({
      use(handler) {
        app.use('/api/iacstack', handler);
      },
      addAuthPolicy() {},
    }),
  });
  const backend = createSpecializedBackend({
    defaultServiceFactories: [
      http,
      createServiceFactory({
        service: coreServices.auditor,
        deps: {},
        factory: () => ({
          async createEvent({ meta }) {
            return {
              async success(options) {
                audits.push({ ...meta, ...options?.meta, outcome: 'submitted' });
              },
              async fail(options) {
                audits.push({ ...meta, ...options.meta, outcome: options.error.message });
              },
            };
          },
        }),
      }),
      mockServices.lifecycle.factory(),
      mockServices.rootLifecycle.factory(),
      mockServices.rootLogger.factory(),
      mockServices.logger.factory(),
      mockServices.auth.factory(),
      mockServices.database.factory(),
      mockServices.scheduler.factory(),
      mockServices.discovery.factory(),
      mockServices.httpAuth.factory(),
      mockServices.userInfo.factory(),
      mockServices.permissions.factory({ result: AuthorizeResult.ALLOW }),
      mockServices.permissionsRegistry.factory(),
      mockServices.rootConfig.factory({
        data: { permission: { enabled: true }, iacstack: { scopes } },
      }),
    ],
  });
  backend.add(plugin);
  await backend.start();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  if (!addr || typeof addr === 'string' || addr.address !== '127.0.0.1')
    throw Error('Loopback required');
  async function api(user: string, path: string, body?: unknown, signal?: AbortSignal) {
    const response = await fetch('http://127.0.0.1:' + addr.port + '/api/iacstack/v1/' + path, {
      headers: {
        'X-Lab': secret,
        authorization: mockCredentials.user.header('user:default/' + user),
        'Content-Type': 'application/json',
        'X-Iacstack-Action': 'confirm',
      },
      signal,
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    return {
      status: response.status,
      data: await response.json(),
      correlation: response.headers.get('x-request-id'),
    };
  }
  return {
    api,
    audits,
    stop: () => {
      server.close();
      return backend.stop();
    },
  };
}
