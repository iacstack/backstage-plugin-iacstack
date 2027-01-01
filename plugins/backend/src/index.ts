import { journalSettings, openStore } from './requestStore';
import { permit } from './access';
import { z } from 'zod';
import {
  coreServices,
  createBackendPlugin,
  type BackstageCredentials,
  type PermissionsService,
} from '@backstage/backend-plugin-api';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { session, readSettings, verifiedOwnership } from './libraries';
import { permissions, Verb } from './access';
import { Failure } from './contract';
import { observeTask, taskJson } from './proposals';
import { router } from './router';
import { repository, type HostPublishing } from './scm';
export type { HostPublishing } from './scm';
export { permissions };
export { controllerCompatibility } from './access';

export async function allowed(service: PermissionsService, credentials: BackstageCredentials) {
  const results = await service.authorize(
    permissions.map((permission) => ({ permission })),
    { credentials },
  );
  return new Set(
    permissions.flatMap((p, i) =>
      results[i]?.result === AuthorizeResult.ALLOW
        ? [p.name.slice('iacstack.'.length) as Verb]
        : [],
    ),
  );
}

export function createIacstackBackend(bindings?: Pick<HostPublishing, 'readers'>) {
  return createBackendPlugin({
    pluginId: 'iacstack',
    register(env) {
      env.registerInit({
        deps: {
          http: coreServices.httpRouter,
          database: coreServices.database,
          scheduler: coreServices.scheduler,
          logger: coreServices.logger,
          discovery: coreServices.discovery,
          serviceAuth: coreServices.auth,
          auditor: coreServices.auditor,
          auth: coreServices.httpAuth,
          userInfo: coreServices.userInfo,
          config: coreServices.rootConfig,
          policy: coreServices.permissions,
          registry: coreServices.permissionsRegistry,
        },
        async init({
          database,
          scheduler,
          logger,
          discovery,
          serviceAuth,
          http,
          auth,
          userInfo,
          config,
          policy,
          registry,
          auditor,
        }) {
          registry.addPermissions(permissions);
          const configAccess = readSettings(config);
          const cfg = journalSettings.optional().parse(config.getOptional('iacstack.requests'));
          const store = cfg
            ? await openStore(database, cfg, () =>
                config.getOptional('iacstack.requests.observations'),
              )
            : undefined;
          permit(store || !configAccess.catalogs.some((c) => c.grants.some((g) => g.history)));
          permit(store || !configAccess.scopes.some((s) => s.platformLab));
          if (store && cfg?.maintenance?.enabled) {
            const journal = store;
            await scheduler.scheduleTask({
              id: 'iacstack-cleanup-' + cfg.tenant,
              scope: 'global',
              frequency: { hours: cfg.maintenance.intervalHours },
              timeout: { minutes: 5 },
              fn: async () => {
                const counts = await journal.purge();
                logger.info('IaC Stack receipt cleanup complete', counts);
              },
            });
          }
          // A dedicated read integration may only narrow the broker's access.
          const reads = repository(
            config.getOptionalBoolean('scaffolder.requireScmUserCredentials')
              ? config
              : (config.getOptionalConfig('iacstack.readAccess') ?? config),
            bindings && { readers: bindings.readers },
          );
          http.use(
            router(
              async (req) => {
                const credentials = await auth.credentials(req, { allow: ['user'] }).catch(() => {
                  throw new Failure(401, 'Unauthenticated');
                });
                if (config.getOptionalBoolean('permission.enabled') !== true)
                  throw new Failure(403, 'Forbidden');
                const user = credentials.principal.userEntityRef;
                const actor = credentials.principal.actor;
                const internal =
                  req.method === 'POST' && req.route?.path === '/v1/internal/requests';
                if (
                  (internal ? actor?.subject !== 'plugin:scaffolder' : !!actor) ||
                  user === 'user:default/guest'
                )
                  throw new Failure(403, 'Forbidden');
                const info = await userInfo.getUserInfo(credentials).catch(() => undefined);
                const ownership = verifiedOwnership(configAccess, user, info);
                await verifyGroups(configAccess, user, ownership, async (ns, name) => {
                  const { token } = await serviceAuth.getPluginRequestToken({
                    onBehalfOf: credentials,
                    targetPluginId: 'catalog',
                  });
                  return taskJson(
                    (await discovery.getBaseUrl('catalog')) +
                      '/entities/by-name/group/' +
                      ns +
                      '/' +
                      name,
                    token,
                  );
                });
                return session(configAccess, user, await allowed(policy, credentials), ownership);
              },
              reads,
              auditor,
              async (p, req, id) => {
                const credentials = await auth.credentials(req, { allow: ['user'] });
                const { token } = await serviceAuth.getPluginRequestToken({
                  onBehalfOf: credentials,
                  targetPluginId: 'scaffolder',
                });
                const base = await discovery.getBaseUrl('scaffolder');
                return observeTask(
                  p,
                  id,
                  (suffix) => taskJson(base + '/v2/tasks/' + id + suffix, token),
                  reads,
                );
              },
              store,
              async (req, id) => {
                const credentials = await auth.credentials(req, { allow: ['user'] });
                if (req.route?.path === '/v1/internal/requests')
                  permit(credentials.principal.actor?.subject === 'plugin:scaffolder');
                else permit(!credentials.principal.actor);
                const { token } = await serviceAuth.getPluginRequestToken({
                  onBehalfOf: credentials,
                  targetPluginId: 'scaffolder',
                });
                return taskJson(
                  (await discovery.getBaseUrl('scaffolder')) + '/v2/tasks/' + id,
                  token,
                );
              },
              (req) => {
                async function call(
                  service: 'catalog' | 'scaffolder',
                  path: string,
                  submission?: Parameters<typeof taskJson>[2],
                ) {
                  const credentials = await auth.credentials(req, { allow: ['user'] });
                  permit(!credentials.principal.actor);
                  const { token } = await serviceAuth.getPluginRequestToken({
                    onBehalfOf: credentials,
                    targetPluginId: service,
                  });
                  return taskJson((await discovery.getBaseUrl(service)) + path, token, submission);
                }
                return {
                  entity: (ref) => call('catalog', '/entities/by-name/template/' + ref.slice(9)),
                  dispatch: (input) => call('scaffolder', '/v2/tasks', input),
                  read: (id, events) =>
                    call(
                      'scaffolder',
                      '/v2/tasks/' + encodeURIComponent(id) + (events ? '/events' : ''),
                    ),
                };
              },
            ),
          );
        },
      });
    },
  });
}
export default createIacstackBackend();

export async function verifyGroups(
  configAccess: ReturnType<typeof readSettings>,
  user: string,
  ownership: Set<string>,
  read: (ns: string, name: string) => Promise<unknown>,
) {
  const groups = new Map<string, string>();
  function check(subject: string, uid?: string) {
    permit(uid && (!groups.has(subject) || groups.get(subject) === uid));
    groups.set(subject, uid);
  }
  for (const s of configAccess.scopes) {
    const mapped = s.grants.find((g) => g.user === user);
    if (!mapped) continue;
    for (const rule of s.groupGrants ?? [])
      if (ownership.has(rule.subject)) check(rule.subject, rule.uid);
    if (mapped.reviewerGroup) check(mapped.reviewerGroup, mapped.reviewerGroupUid);
  }
  for (const c of configAccess.catalogs)
    for (const g of c.grants)
      if (g.subject.startsWith('group:') && ownership.has(g.subject)) {
        if (g.groupUid && g.history) permit(g.groupUid === g.history.groupUid);
        check(g.subject, g.history?.groupUid ?? g.groupUid);
      }
  for (const [group, uid] of groups) {
    permit(ownership.has(group));
    const [ns, name] = group.slice(6).split('/');
    permit(ns !== '.' && ns !== '..' && name !== '.' && name !== '..');
    const entity = z
      .object({
        kind: z.literal('Group'),
        metadata: z.object({
          namespace: z.string().default('default'),
          name: z.string(),
          uid: z.string().min(1),
        }),
        relations: z.array(z.object({ type: z.string(), targetRef: z.string() })),
      })
      .parse(await read(ns, name));
    permit(
      entity.metadata.name === name &&
        entity.metadata.namespace === ns &&
        uid === entity.metadata.uid &&
        entity.relations.some((r) => r.type === 'hasMember' && r.targetRef === user),
    );
  }
}
