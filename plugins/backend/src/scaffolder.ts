import { checkedJson } from './offering';
import { coreServices, createBackendModule } from '@backstage/backend-plugin-api';
import {
  createTemplateAction,
  scaffolderActionsExtensionPoint,
} from '@backstage/plugin-scaffolder-node';
import { session, readSettings, Session, verifiedOwnership } from './libraries';
import { libraryPreview } from './catalog';
import { client, permit, Access } from './access';
import { order, propose } from './gitops';
import { repository, Repository } from './scm';
import { proposeGolden } from './golden';
import type { BackstageCredentials } from '@backstage/backend-plugin-api';
import { allowed } from './index';

export function goldenAction(
  resolve: (credentials: BackstageCredentials) => Promise<Access[] | Session>,
  repo: Repository,
) {
  return createTemplateAction({
    id: 'iacstack:golden',
    description: 'Propose a reviewed Golden Path or its GitOps manifests',
    schema: {
      input: (z) =>
        z
          .object({ payload: z.string().max(49152), stamp: z.string().regex(/^[a-f0-9]{64}$/) })
          .strict(),
      output: { url: (z) => z.string(), expected: (z) => z.string() },
    },
    async handler(ctx) {
      try {
        permit(!ctx.isDryRun && ctx.templateInfo?.entityRef === 'template:default/iacstack-golden');
        const principal = await resolve(await ctx.getInitiatorCredentials());
        const payload = checkedJson(ctx.input.payload);
        const bound: Repository = (s) => repo(s, ctx);
        const result =
          !Array.isArray(principal) &&
          payload &&
          typeof payload === 'object' &&
          Object.hasOwn(payload, 'catalog')
            ? await libraryPreview(principal, payload, bound, false, {
                task: ctx.task.id,
                stamp: ctx.input.stamp,
              })
            : await proposeGolden(
                Array.isArray(principal) ? principal : principal.access,
                { payload, stamp: ctx.input.stamp },
                ctx.task.id,
                bound,
              );
        permit('url' in result);
        ctx.output('url', result.url);
        ctx.output('expected', result.expected);
      } catch {
        throw Error(
          'Proposal unavailable. Review permissions, published revision, preview and existing branch or PR before resubmitting.',
        );
      }
    },
  });
}

export default createBackendModule({
  pluginId: 'scaffolder',
  moduleId: 'iacstack',
  register(env) {
    env.registerInit({
      deps: {
        config: coreServices.rootConfig,
        auth: coreServices.auth,
        policy: coreServices.permissions,
        userInfo: coreServices.userInfo,
        actions: scaffolderActionsExtensionPoint,
      },
      async init({ config, auth, policy, userInfo, actions }) {
        const configAccess = readSettings(config);
        const repo = repository(config);
        async function resolve(credentials: BackstageCredentials) {
          permit(
            auth.isPrincipal(credentials, 'user') &&
              !credentials.principal.actor &&
              credentials.principal.userEntityRef !== 'user:default/guest' &&
              config.getOptionalBoolean('permission.enabled') === true,
          );
          const user = credentials.principal.userEntityRef;
          const info = await userInfo.getUserInfo(credentials).catch(() => undefined);
          return session(
            configAccess,
            user,
            await allowed(policy, credentials),
            verifiedOwnership(configAccess, user, info),
          );
        }
        actions.addActions(
          goldenAction(resolve, repo),
          createTemplateAction({
            id: 'iacstack:propose',
            description: 'Open a governed IaC Stack pull request',
            schema: {
              input: (z) =>
                z
                  .object({
                    name: z.string(),
                    environment: z.string(),
                    size: z.enum(['small', 'medium']),
                  })
                  .strict(),
              output: { url: (z) => z.string(), expected: (z) => z.string() },
            },
            async handler(ctx) {
              try {
                const credentials = await ctx.getInitiatorCredentials();
                permit(!ctx.isDryRun);
                const product = (['instance', 'environment'] as const).find(
                  (k) => ctx.templateInfo?.entityRef === 'template:default/iacstack-' + k,
                );
                permit(product);
                const params = order.parse(ctx.input);
                const destinations = (await resolve(credentials)).access.filter(
                  (a) =>
                    a.allowed('template') &&
                    a.scope.environment === params.environment &&
                    a.scope.catalog?.templates.includes(product),
                );
                permit(destinations.length === 1);
                const c = await client(destinations[0]);
                const result = await propose(
                  c,
                  product,
                  params,
                  ctx.task.id,
                  await repo(c.scope, ctx),
                );
                ctx.output('url', result.url);
                ctx.output('expected', result.expected);
              } catch {
                throw Error(
                  'Request unavailable. Check the template, scope, existing branch, stack or PR before resubmitting.',
                );
              }
            },
          }),
        );
      },
    });
  },
});
