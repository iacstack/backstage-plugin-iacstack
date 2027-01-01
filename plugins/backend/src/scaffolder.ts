import { isComposition, proposeLab } from './platformLab';
import { tracked } from './requests';
type Send = (
  c: BackstageCredentials,
  b: unknown,
) => Promise<{ id: string; replay?: boolean; stopped?: boolean }>;
import { capture, templateDestination, taskJson } from './proposals';
import { checkedJson } from './offering';
import { coreServices, createBackendModule } from '@backstage/backend-plugin-api';
import {
  createTemplateAction,
  scaffolderActionsExtensionPoint,
} from '@backstage/plugin-scaffolder-node';
import { authorizationKey, session, readSettings, Session, verifiedOwnership } from './libraries';
import { libraryPreview } from './catalog';
import { client, permit, Access } from './access';
import { order, propose } from './gitops';
import { repository, Repository, type HostPublishing } from './scm';
import { proposeGolden } from './golden';
import type { BackstageCredentials } from '@backstage/backend-plugin-api';
import { allowed, verifyGroups } from './index';

export function trackingPath(baseUrl: string, id: string) {
  permit(/^[a-zA-Z0-9_-]{1,128}$/.test(id));
  const prefix = new URL(baseUrl).pathname.split('/').filter(Boolean);
  return [...prefix, 'iacstack'].join('/') + '?proposal=' + id;
}
function receiptText(raw?: string) {
  return raw
    ? 'Review proposed / Revisão proposta · ' + JSON.parse(raw).proof.createdAt
    : 'No verified receipt. Check Git. / Sem comprovante verificado. Consulte o Git.';
}
export function goldenAction(
  resolve: (credentials: BackstageCredentials) => Promise<Access[] | Session>,
  repo: Repository,
  baseUrl = 'http://localhost',
  send?: Send,
  tenant?: string,
) {
  return createTemplateAction({
    id: 'iacstack:golden',
    description: 'Propose a reviewed Golden Path or its GitOps manifests',
    schema: {
      input: (z) =>
        z
          .object({
            confirmation: z.string().optional(),
            payload: z.string().max(49152),
            stamp: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      output: {
        trackingPath: (z) => z.string(),
        statusText: (z) => z.string(),
        receipt: (z) => z.string().optional(),
        url: (z) => z.string(),
        expected: (z) => z.string(),
      },
    },
    async handler(ctx) {
      try {
        permit(!ctx.isDryRun && ctx.templateInfo?.entityRef === 'template:default/iacstack-golden');
        const credentials = await ctx.getInitiatorCredentials();
        const principal = await resolve(credentials);
        const payload = checkedJson(ctx.input.payload);
        const journal = !Array.isArray(principal) && tracked(principal, payload);
        permit(journal === !!ctx.input.confirmation);
        if (journal) {
          permit(send);
          const result = await send(credentials, {
            op: 'reserve',
            task: ctx.task.id,
            ...ctx.input,
          });
          permit(result.id === ctx.input.confirmation && !result.replay);
        }
        const scopeKey = authorizationKey(principal);
        const checked: Repository = async (s, action) => {
          const adapter = await repo(s, action);
          return {
            ...adapter,
            publish: async (change) => {
              permit(scopeKey === authorizationKey(await resolve(credentials)));
              return adapter.publish(change);
            },
          };
        };
        const tracking = capture(
          checked,
          Array.isArray(principal) ? { access: principal, user: '' } : principal,
          payload,
          ctx.task.id,
          undefined,
          ctx.input.confirmation,
        );
        const bound: Repository = (s) => tracking.bound(s, ctx);
        const result =
          !Array.isArray(principal) && tenant && isComposition(payload)
            ? await proposeLab(principal, payload, ctx.input.stamp, ctx.task.id, bound, tenant)
            : !Array.isArray(principal) &&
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
        const receipt = tracking.receipt();
        if (journal && receipt && send)
          await send(credentials, { op: 'finish', task: ctx.task.id, ...ctx.input, receipt });
        ctx.output('trackingPath', trackingPath(baseUrl, ctx.task.id));
        ctx.output('statusText', receiptText(receipt));
        if (receipt) ctx.output('receipt', receipt);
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

export function createScaffolderModule(bindings?: HostPublishing) {
  return createBackendModule({
    pluginId: 'scaffolder',
    moduleId: 'iacstack',
    register(env) {
      env.registerInit({
        deps: {
          config: coreServices.rootConfig,
          discovery: coreServices.discovery,
          auth: coreServices.auth,
          policy: coreServices.permissions,
          userInfo: coreServices.userInfo,
          actions: scaffolderActionsExtensionPoint,
        },
        async init({ discovery, config, auth, policy, userInfo, actions }) {
          const configAccess = readSettings(config);
          const repo = repository(config, bindings);
          async function resolve(credentials: BackstageCredentials) {
            permit(
              auth.isPrincipal(credentials, 'user') &&
                !credentials.principal.actor &&
                credentials.principal.userEntityRef !== 'user:default/guest' &&
                config.getOptionalBoolean('permission.enabled') === true,
            );
            const user = credentials.principal.userEntityRef;
            const info = await userInfo.getUserInfo(credentials).catch(() => undefined);
            const ownership = verifiedOwnership(configAccess, user, info);
            await verifyGroups(configAccess, user, ownership, async (ns, name) => {
              const { token } = await auth.getPluginRequestToken({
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
          }
          const baseUrl = config.getOptionalString('app.baseUrl') ?? 'http://localhost';
          const send: Send = async (credentials, b) => {
            const { token } = await auth.getPluginRequestToken({
              onBehalfOf: credentials,
              targetPluginId: 'iacstack',
            });
            const response = await fetch(
              (await discovery.getBaseUrl('iacstack')) + '/v1/internal/requests',
              {
                method: 'POST',
                redirect: 'error',
                headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
                body: JSON.stringify(b),
                signal: AbortSignal.timeout(120000),
              },
            );
            permit(response.ok);
            return response.json();
          };
          if (
            configAccess.scopes.some((s) => s.platformLab?.direct) ||
            configAccess.catalogs.some((c) =>
              c.destinations.some((d) => d.delivery === 'kubernetesIntent'),
            )
          )
            actions.addActions(
              createTemplateAction({
                id: 'iacstack:intent',
                schema: {
                  input: (z) =>
                    z
                      .object({
                        payload: z.string().max(49152),
                        stamp: z.string().regex(/^[a-f0-9]{64}$/),
                        confirmation: z.string().uuid(),
                      })
                      .strict(),
                  output: { trackingPath: (z) => z.string() },
                },
                async handler(ctx) {
                  try {
                    permit(
                      !ctx.isDryRun &&
                        ctx.templateInfo?.entityRef === 'template:default/iacstack-intent',
                    );
                    const credentials = await ctx.getInitiatorCredentials();
                    const p = await resolve(credentials);
                    permit(tracked(p, checkedJson(ctx.input.payload)));
                    const result = await send(credentials, {
                      op: 'create',
                      task: ctx.task.id,
                      ...ctx.input,
                    });
                    permit(result.id === ctx.input.confirmation);
                    ctx.output(
                      'trackingPath',
                      trackingPath(baseUrl, ctx.task.id).split('?')[0] +
                        '?area=myRequests&request=' +
                        result.id,
                    );
                    permit(!result.stopped);
                  } catch {
                    throw Error(
                      'Check My Requests before any further action. / Consulte Minhas solicitações antes de prosseguir.',
                    );
                  }
                },
              }),
            );
          actions.addActions(
            goldenAction(
              resolve,
              repo,
              baseUrl,
              send,
              config.getOptionalString('iacstack.requests.tenant'),
            ),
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
                output: {
                  receipt: (z) => z.string().optional(),
                  trackingPath: (z) => z.string(),
                  statusText: (z) => z.string(),
                  url: (z) => z.string(),
                  expected: (z) => z.string(),
                },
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
                  const principal = await resolve(credentials);
                  const c = await client(
                    templateDestination(principal, product, params.environment),
                  );
                  const tracking = capture(repo, principal, params, ctx.task.id, product);
                  const adapter = await tracking.bound(c.scope, ctx);
                  const scopeKey = authorizationKey(principal);
                  const result = await propose(c, product, params, ctx.task.id, {
                    ...adapter,
                    publish: async (change) => {
                      permit(scopeKey === authorizationKey(await resolve(credentials)));
                      return adapter.publish(change);
                    },
                  });
                  const receipt = tracking.receipt();
                  ctx.output('trackingPath', trackingPath(baseUrl, ctx.task.id));
                  ctx.output('statusText', receiptText(receipt));
                  if (receipt) ctx.output('receipt', receipt);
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
}
export default createScaffolderModule();
