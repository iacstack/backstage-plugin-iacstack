import { coreServices, createBackendModule } from '@backstage/backend-plugin-api';
import { DefaultGithubCredentialsProvider, ScmIntegrations } from '@backstage/integration';
import {
  createTemplateAction,
  scaffolderActionsExtensionPoint,
} from '@backstage/plugin-scaffolder-node';
import { client, settings, access, permit } from './access';
import { order, propose, scm } from './gitops';
import { allowed } from './index';

export default createBackendModule({
  pluginId: 'scaffolder',
  moduleId: 'iacstack',
  register(env) {
    env.registerInit({
      deps: {
        config: coreServices.rootConfig,
        auth: coreServices.auth,
        policy: coreServices.permissions,
        actions: scaffolderActionsExtensionPoint,
      },
      async init({ config, auth, policy, actions }) {
        const scopes = settings.parse(config.get('iacstack.scopes'));
        const provider = DefaultGithubCredentialsProvider.fromIntegrations(
          ScmIntegrations.fromConfig(config),
        );
        actions.addActions(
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
                permit(
                  auth.isPrincipal(credentials, 'user') &&
                    config.getOptionalBoolean('permission.enabled') === true &&
                    !ctx.isDryRun,
                );
                const product = (['instance', 'environment'] as const).find(
                  (k) => ctx.templateInfo?.entityRef === 'template:default/iacstack-' + k,
                );
                permit(product);
                const params = order.parse(ctx.input);
                const destinations = access(
                  scopes,
                  credentials.principal.userEntityRef,
                  await allowed(policy, credentials),
                ).filter(
                  (a) =>
                    a.allowed('template') &&
                    a.scope.environment === params.environment &&
                    a.scope.catalog?.templates.includes(product),
                );
                permit(destinations.length === 1);
                const c = await client(destinations[0]);
                const repo = c.scope.catalog;
                permit(repo);
                const { token } = await provider.getCredentials({
                  url: 'https://github.com/' + repo.owner + '/' + repo.repository,
                });
                permit(token);
                const result = await propose(c, product, params, ctx.task.id, scm(token));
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
