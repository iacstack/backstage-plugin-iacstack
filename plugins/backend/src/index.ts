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
import { repository } from './scm';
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

export default createBackendPlugin({
  pluginId: 'iacstack',
  register(env) {
    env.registerInit({
      deps: {
        http: coreServices.httpRouter,
        database: coreServices.database,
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
        const store = cfg ? await openStore(database, cfg) : undefined;
        permit(store || !configAccess.catalogs.some((c) => c.grants.some((g) => g.history)));
        // A dedicated read integration may only narrow the broker's access.
        const reads = repository(
          config.getOptionalBoolean('scaffolder.requireScmUserCredentials')
            ? config
            : (config.getOptionalConfig('iacstack.readAccess') ?? config),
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
              const internal = req.method === 'POST' && req.route?.path === '/v1/internal/requests';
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
              permit(credentials.principal.actor?.subject === 'plugin:scaffolder');
              const { token } = await serviceAuth.getPluginRequestToken({
                onBehalfOf: credentials,
                targetPluginId: 'scaffolder',
              });
              return taskJson(
                (await discovery.getBaseUrl('scaffolder')) + '/v2/tasks/' + id,
                token,
              );
            },
          ),
        );
      },
    });
  },
});

export async function verifyGroups(
  configAccess: ReturnType<typeof readSettings>,
  user: string,
  ownership: Set<string>,
  read: (ns: string, name: string) => Promise<unknown>,
) {
  const groups = new Map<string, string | undefined>();
  for (const s of configAccess.scopes)
    for (const g of s.grants)
      if (g.user === user && g.reviewerGroup) {
        permit(!groups.has(g.reviewerGroup) || groups.get(g.reviewerGroup) === g.reviewerGroupUid);
        groups.set(g.reviewerGroup, g.reviewerGroupUid);
      }
  for (const c of configAccess.catalogs)
    for (const g of c.grants)
      if (g.history?.groupUid && ownership.has(g.subject)) {
        permit(!groups.get(g.subject) || groups.get(g.subject) === g.history.groupUid);
        groups.set(g.subject, g.history.groupUid);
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
