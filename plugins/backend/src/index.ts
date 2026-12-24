import {
  coreServices,
  createBackendPlugin,
  type BackstageCredentials,
  type PermissionsService,
} from '@backstage/backend-plugin-api';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { access, permissions, settings, Verb } from './access';
import { Failure } from './contract';
import { router } from './router';
import { repository } from './scm';
export { permissions };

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
        auditor: coreServices.auditor,
        auth: coreServices.httpAuth,
        userInfo: coreServices.userInfo,
        config: coreServices.rootConfig,
        policy: coreServices.permissions,
        registry: coreServices.permissionsRegistry,
      },
      async init({ http, auth, userInfo, config, policy, registry, auditor }) {
        registry.addPermissions(permissions);
        const scopes = settings.parse(config.get('iacstack.scopes'));
        http.use(
          router(
            async (req) => {
              const credentials = await auth.credentials(req, { allow: ['user'] }).catch(() => {
                throw new Failure(401, 'Unauthenticated');
              });
              if (config.getOptionalBoolean('permission.enabled') !== true)
                throw new Failure(403, 'Forbidden');
              const user = credentials.principal.userEntityRef;
              if (credentials.principal.actor || user === 'user:default/guest')
                throw new Failure(403, 'Forbidden');
              const info = await userInfo.getUserInfo(credentials).catch(() => undefined);
              const ownership = new Set(
                info?.userEntityRef === user ? info.ownershipEntityRefs : [],
              );
              return {
                user,
                access: access(scopes, user, await allowed(policy, credentials), ownership),
              };
            },
            repository(config),
            auditor,
          ),
        );
      },
    });
  },
});
