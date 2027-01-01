import type { FlowClient } from './flow';
import { labCatalog } from './platformLab';
import { controllerCapability, supportsNativeBindings } from './versions';
import { hasHistory, type RequestStore } from './requestStore';
import {
  confirm,
  tracked,
  receive,
  requestDetail,
  registerRequest,
  associateTask,
} from './requests';
import { eligible as allowedOperation, nativeOptions } from './commands';
import { publications } from './publications';
import { checkedJson } from './offering';
import { snapshot as catalogSnapshot } from './snapshot';
import { trace } from './trace';
import { policyReport } from './evidence';
import express, { Request } from 'express';
import type { AuditorService } from '@backstage/backend-plugin-api';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  Access,
  labActive,
  controllerVersion,
  isNative,
  Client,
  authorized,
  client,
  compatible,
  runtime as discover,
  checkResource,
  list,
  permit,
  resources,
  supported,
  valid,
} from './access';
import {
  capabilities,
  Failure,
  Stack,
  code,
  dns,
  label,
  requestView,
  checkView,
  slotView,
  metadata,
  stackReader,
  summary,
  requireThat,
} from './contract';
import {
  readStack,
  snapshot,
  currentGate,
  execute,
  input,
  options,
  runSpec,
  target,
  prepareRetry,
} from './commands';
import { readRetry, receipt } from './retry';
import { goldenInput } from './blueprint';
import { authorizationKey, describe, Session, selectLibrary } from './libraries';
import {
  libraryPreview,
  libraryView,
  authorizeCatalog,
  catalogPreview,
  details,
  search,
  simulate,
} from './catalog';
import { offer, preview, form, destination } from './golden';
import type { Repository } from './scm';
import { unavailable } from './scm';
import { current, evidence, history, review, steps } from './evidence';

export const areas = ['operations', 'studio', 'catalog', 'review'] as const;
type Area = (typeof areas)[number];
export function permitsArea(a: Access, area: Area) {
  if (!a.allowed('fleet')) return false;
  switch (area) {
    case 'operations':
      return true;
    case 'studio':
      return offer(a)?.mode === 'design';
    case 'catalog':
      return (
        offer(a)?.mode === 'consume' ||
        !!(a.allowed('template') && a.scope.catalog?.templates.length)
      );
    case 'review':
      return (
        a.allowed('detail') &&
        a.allowed('execution') &&
        a.allowed('artifact') &&
        a.allowed('review') &&
        a.allowed('decide') &&
        (!!a.scope.argo || !!a.scope.tektonReviews?.length) &&
        a.scope.artifacts.length > 0 &&
        a.grant.targets.some(
          (t) =>
            t.authorizedRunner === controllerVersion ||
            (isNative(t.authorizedRunner) &&
              t.native &&
              (t.native.engine === 'argo' ? !!a.scope.argo : !!a.scope.tektonReviews?.length) &&
              t.native.operations.includes('review') &&
              t.native.operations.includes('decide')),
        )
      );
  }
}
export function pendingTarget(c: Client, s: Stack, version = controllerVersion) {
  const row = summary(s);
  if (
    row.state !== 'approval' ||
    row.current === false ||
    s.metadata.deletionTimestamp ||
    s.spec.suspend ||
    s.spec.lifecycle?.destroy ||
    (isNative(version) ? !allowedOperation(c, s, version, 'decide') : !target(c, s))
  )
    return false;
  // Reuse the decision preconditions. No artifact or plan bytes enter the queue.
  try {
    return c.scope.artifacts.includes(currentGate(s).artifact);
  } catch {
    return false;
  }
}
// Only platform-pinned attributes of the exact live gate enter review filters.
export function reviewContext(a: Access, s: Stack) {
  if (!a.allowed('review') || !a.allowed('decide')) return;
  const m = s.metadata,
    x = s.status.execution,
    g = x?.approval;
  const pin = a.grant.targets.find((t) => t.name === m.name)?.reviewContext;
  if (
    !pin ||
    !g ||
    pin.uid !== m.uid ||
    pin.generation !== m.generation ||
    pin.workflowUID !== x?.workflowUID ||
    pin.planID !== g.planID ||
    pin.nodeID !== g.nodeID ||
    pin.reviewDigest !== g.preview?.sha256
  )
    return;
  const { requestId, risk, squad } = pin;
  return { requestId, risk, squad };
}
export async function inventory(a: Access, area: Area = 'operations') {
  permit(permitsArea(a, area));
  const { cluster, namespace, team, entities, environment } = a.scope;
  const scope = {
    mine: a.mine,
    cluster,
    namespace,
    team,
    environment,
    entities,
    templates:
      a.allowed('template') && a.scope.catalog && !unavailable(a.scope.catalog)
        ? a.scope.catalog.templates
        : undefined,
    golden: offer(a),
  };
  try {
    const c = await client(a);
    const reviewVersion = area === 'review' ? await discover(c) : undefined;
    if (area === 'review') {
      supported(reviewVersion === controllerVersion || isNative(reviewVersion));
      permit(
        (await authorized(c, 'create', resources.approval)) &&
          (await authorized(c, 'get', resources.approval)),
      );
    }
    const page = await list(c.call, c.base + resources.stack);
    if ((scope.golden || scope.templates?.length) && !(await compatible(c))) {
      scope.golden = undefined;
      scope.templates = undefined;
    }
    const incompatible: Array<{ name: string; uid: string; generation: number }> = [];
    const rows = page.items.flatMap((item) => {
      const parsed = stackReader(c.scope.deployment.version).safeParse(item);
      if (!parsed.success || parsed.data.metadata.namespace !== namespace) {
        page.partial = true;
        const identity = z
          .object({
            apiVersion: z.literal('iacstack.io/v1alpha1'),
            kind: z.literal('IaCStack'),
            metadata,
          })
          .safeParse(item);
        if (
          area === 'operations' &&
          identity.success &&
          identity.data.metadata.namespace === namespace
        ) {
          const { name, uid, generation } = identity.data.metadata;
          incompatible.push({ name, uid, generation });
        }
        return [];
      }
      const s = parsed.data;
      if (area === 'review' && !pendingTarget(c, s, reviewVersion)) return [];
      return [
        {
          ...summary(s),
          ...scope,
          ...(area === 'review' ? reviewContext(a, s) : {}),
          service: code(s.metadata.labels?.['iacstack.io/service']),
          detail: c.allowed('detail'),
          ...(c.allowed('topology') ? { deps: s.spec.dependsOn.map((d) => d.name) } : {}),
        },
      ];
    });
    const known = new Set(rows.map((r) => r.name));
    return {
      ...scope,
      status: page.partial ? 'Partial' : 'Connected',
      rows: [
        ...incompatible.map((m) => ({
          ...scope,
          ...m,
          detail: false,
          state: 'unknown',
          reason: 'IncompatibleContract',
          condition: 'Unknown',
          drift: 'Unknown',
          policy: 'Unknown',
        })),
        ...rows.map(({ deps, ...r }) => ({
          ...r,
          dependencies: deps?.filter((d) => known.has(d)),
          unresolved: deps?.some((d) => !known.has(d)),
        })),
      ],
    };
  } catch (e) {
    return {
      ...scope,
      golden: undefined,
      templates: undefined,
      status: e instanceof Failure && e.status === 403 ? 'Forbidden' : 'Unavailable',
    };
  }
}
async function fleet(p: Session, requested: unknown) {
  const scopes = p.access,
    catalogs = (p.libraries ?? []).map(describe);
  const keyOf = (mode: string) => (mode === 'design' ? 'studio' : 'catalog');
  const platforms = scopes
    .filter(
      (a) =>
        a.scope.platformLab &&
        labActive(a) &&
        a.allowed('consume') &&
        a.allowed('observeIntent') &&
        a.allowed('requests.readOwn') &&
        (!a.scope.platformLab.direct || a.allowed('submitIntent')),
    )
    .map((a) => ({ cluster: a.scope.cluster, namespace: a.scope.namespace }));
  const allowedAreas = areas.filter(
    (key) =>
      (key === 'catalog' && platforms.length > 0) ||
      scopes.some((a) => !a.scope.platformLab && permitsArea(a, key)) ||
      catalogs.some((c) => keyOf(c.mode) === key),
  );
  const available = hasHistory(p) ? [...allowedAreas, 'myRequests'] : allowedAreas;
  if (
    requested === 'myRequests' ||
    (!requested && hasHistory(p) && (!allowedAreas.length || allowedAreas.includes('catalog')))
  ) {
    permit(hasHistory(p));
    return {
      observedAt: new Date().toISOString(),
      groups: [],
      areas: available,
      area: 'myRequests',
      catalogs: [],
    };
  }
  const area = z.enum(areas).optional().parse(requested) ?? allowedAreas[0];
  permit(area && allowedAreas.includes(area));
  const selected = catalogs.filter((c) => keyOf(c.mode) === area);
  // Central browsing needs no cluster list or token. Keep older destinations separate.
  const visible = selected.length
    ? []
    : scopes.filter((a) => !a.scope.platformLab && permitsArea(a, area));
  const groups = [];
  for (let i = 0; i < visible.length; i += 4)
    groups.push(...(await Promise.all(visible.slice(i, i + 4).map((a) => inventory(a, area)))));
  return {
    observedAt: new Date().toISOString(),
    groups,
    areas: available,
    area,
    catalogs: selected,
    ...(platforms.length && area === 'catalog' ? { platforms } : {}),
  };
}
export async function retryView(
  c: Client,
  s: Stack,
  execution: unknown,
  version: Awaited<ReturnType<typeof discover>>,
) {
  if (version !== controllerVersion && !isNative(version))
    return {
      state: 'Unavailable',
      reason: 'IncompatibleRuntime',
    };
  if (!c.allowed('execution')) return { state: 'Unavailable', reason: 'Forbidden' };
  if (!(isNative(version) ? allowedOperation(c, s, version, 'retry') : capabilities(s)?.retry))
    return { state: 'Unavailable', reason: 'CapabilityNotVerified' };
  const x = s.status.execution;
  const eligible = x?.retryEligible;
  const reason = code(x?.retryBlockedReason) ?? 'EvidenceUnavailable';
  let record;
  if (x?.retryRequest && c.allowed('requests')) {
    try {
      record = await readRetry(c, s, x.retryRequest);
    } catch {
      /* inaccessible or replaced */
    }
  }
  if (eligible !== true || x?.retryBlockedReason !== undefined) {
    if (reason === 'RetryRequestExists' && x?.workflow && c.allowed('requests')) {
      try {
        const existing = await readRetry(c, s, { name: 'retry-' + x.workflow });
        if (existing.previousUID === x.workflowUID) record = existing;
      } catch {
        /* do not infer acceptance */
      }
    }
    return { state: eligible === false ? 'Blocked' : 'Unknown', reason, eligible, record };
  }
  try {
    const q = await prepareRetry(c, s, execution, version);
    try {
      const existing = await readRetry(c, s, { name: q.name, binding: q.previous.binding });
      return { state: 'Blocked', reason: 'RetryRequestExists', eligible, record: existing };
    } catch (e) {
      if (!(e instanceof Failure && e.status === 404)) throw e;
    }
    return { state: 'Eligible', eligible, previous: q.previous, record };
  } catch (e) {
    return {
      state: 'Unavailable',
      eligible,
      reason: e instanceof Failure ? e.code : 'EvidenceUnavailable',
      record,
    };
  }
}
export async function detail(c: Client, s: Stack, execution: unknown, rawSpec: unknown) {
  const name = s.metadata.name;
  const version = await discover(c);
  const native = isNative(version);
  const runtime = version === controllerVersion || native;
  const caps = native ? s.status.capabilities : runtime ? capabilities(s) : undefined;
  const enabled =
    !!caps &&
    !s.metadata.deletionTimestamp &&
    !s.spec.lifecycle?.destroy &&
    !s.spec.suspend &&
    !!target(c, s, version) &&
    ['Continuous', 'OnDemand'].includes(summary(s).mode);
  let choices,
    canReconcile = false,
    slot,
    managed = false;
  if (c.allowed('requests') || c.allowed('reconcile')) {
    try {
      slot = slotView(s, await c.call(c.base + resources.slot + '/' + name));
    } catch (e) {
      slot = { state: e instanceof Failure ? e.code : 'Unknown' };
    }
  }
  if (enabled) {
    if (
      c.allowed('requests') &&
      c.allowed('run') &&
      allowedOperation(c, s, version, 'run') &&
      (await authorized(c, 'create', resources.run)) &&
      (await authorized(c, 'get', resources.run))
    ) {
      try {
        choices = native ? nativeOptions(c, s) : options(c, s);
      } catch {
        /* incomplete target inventory */
      }
    }
    if (
      allowedOperation(c, s, version, 'reconcile') &&
      c.allowed('reconcile') &&
      slot &&
      'version' in slot
    ) {
      try {
        runSpec(c, s, {}, version);
        canReconcile = await authorized(c, 'patch', resources.slot, name);
      } catch {
        /* base target is outside the grant */
      }
    }
    if (
      (s.status.execution?.integration?.engine === 'tekton'
        ? c.scope.tektonReviews?.length
        : c.argo) &&
      c.allowed('execution') &&
      c.allowed('artifact') &&
      c.allowed('review')
    ) {
      try {
        managed =
          allowedOperation(c, s, version, 'review') &&
          c.scope.artifacts.includes(currentGate(s).artifact);
      } catch {
        /* no eligible gate */
      }
    }
  }
  const src = s.spec.sourceRef;
  let source;
  try {
    const u = new URL(src.repository);
    if (
      u.protocol === 'https:' &&
      c.scope.sourceHosts.includes(u.host) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^[a-z0-9._/-]+$/i.test(src.path)
    )
      source = { repository: u.href, path: src.path, version: code(src.version) };
  } catch {
    /* unpublished source */
  }
  return {
    row: summary(s),
    snapshot: snapshot(s),
    runtime,
    platform: {
      catalog: controllerCapability(version, 'catalog'),
      composition: controllerCapability(version, 'composition'),
      impact: c.allowed('requests.readImpact')
        ? controllerCapability(version, 'impact')
        : { status: 'denied' },
      attempts: c.allowed('requests.readAttempts')
        ? controllerCapability(version, 'attempts')
        : { status: 'denied' },
    },
    publications:
      supportsNativeBindings(version) &&
      c.allowed('execution') &&
      allowedOperation(c, s, version, 'publications')
        ? publications(s, rawSpec)
        : undefined,
    capabilities: caps && {
      engine: caps.engine,
      alias: caps.alias,
      claim: caps.claimProtocol,
      reviewDigest: caps.reviewDigest,
      managed: caps.managedApproval,
      retry: caps.retry,
      check: caps.check,
    },
    source,
    lifecycle: s.spec.lifecycle?.deletionPolicy,
    suspended: s.spec.suspend,
    slot,
    attempt: c.allowed('execution') ? current(s) : undefined,
    trace: !!(c.scope.links && c.grant.provenance && c.allowed('requests')),
    policyReport: !!(c.scope.reports?.policy && c.allowed('execution') && c.allowed('artifact')),
    requests: c.allowed('requests'),
    history: c.allowed('history') && c.allowed('execution'),
    choices,
    canReconcile,
    canCheck: !!(
      enabled &&
      allowedOperation(c, s, version, 'check') &&
      c.allowed('requests') &&
      c.allowed('check') &&
      (await discover(c, true)) === version &&
      (await authorized(c, 'create', checkResource)) &&
      (await authorized(c, 'get', checkResource)) &&
      (await authorized(c, 'list', checkResource))
    ),
    retry: await retryView(c, s, execution, version),
    managed,
    canDecide:
      managed &&
      allowedOperation(c, s, version, 'decide') &&
      c.allowed('decide') &&
      (await authorized(c, 'create', resources.approval)) &&
      (await authorized(c, 'get', resources.approval)),
  };
}
async function records(c: Client, s: Stack) {
  permit(c.allowed('requests'));
  const result = await list(c.call, c.base + resources.run);
  const requests = result.items.flatMap((item) => {
    try {
      const view = requestView(s, item);
      return view ? [view] : [];
    } catch {
      result.partial = true;
      return [];
    }
  });
  const checks: NonNullable<ReturnType<typeof checkView>>[] = [];
  if (c.allowed('check')) {
    try {
      permit(await authorized(c, 'list', checkResource));
      const page = await list(c.call, c.base + checkResource);
      result.partial ||= page.partial;
      for (const item of page.items) {
        const view = checkView(s, item);
        if (view) checks.push(view);
      }
    } catch {
      result.partial = true;
    }
  }
  let decisions;
  if (c.allowed('review')) {
    try {
      const page = await list(c.call, c.base + resources.approval);
      result.partial ||= page.partial;
      decisions = page.items.flatMap((item) => {
        const record = z
          .object({
            metadata: z.object({ name: dns, creationTimestamp: z.string() }),
            spec: z.object({
              stackUID: z.string(),
              stack: dns,
              workflowUID: z.string(),
              decision: z.enum(['Approve', 'Reject']),
            }),
          })
          .parse(item);
        return record.spec.stackUID === s.metadata.uid && record.spec.stack === s.metadata.name
          ? [
              {
                name: record.metadata.name,
                submitted: record.metadata.creationTimestamp,
                decision: record.spec.decision,
                workflow: record.spec.workflowUID,
              },
            ]
          : [];
      });
    } catch {
      result.partial = true;
    }
  }
  return { requests: [...requests, ...checks], decisions, partial: result.partial };
}
const params = z.object({
  cluster: label,
  ns: label,
  stack: dns,
  uid: z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/),
  operation: z.enum([
    'status',
    'trace',
    'policy',
    'retry',
    'requests',
    'history',
    'steps',
    'review',
    'logs',
    'artifact',
    'commands',
  ]),
});
type Principal = Session;
export function router(
  authenticate: (req: Request) => Promise<Principal>,
  repo: Repository,
  auditor?: AuditorService,
  observe?: (p: Session, req: Request, id: string) => Promise<unknown>,
  store?: RequestStore,
  task?: (req: Request, id: string) => Promise<unknown>,
  flow?: (req: Request) => FlowClient,
) {
  const r = express.Router();
  const limits = new Map<string, { reset: number; count: number }>();
  r.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    });
    next();
  });
  r.use(
    express.json({
      limit: '64kb',
      strict: true,
      verify: (_req, _res, body) => {
        checkedJson(body.toString('utf8'));
      },
    }),
  );
  function route(fn: (p: Principal, req: Request) => Promise<unknown>): express.RequestHandler {
    return async (req, res) => {
      try {
        const p = await authenticate(req);
        const key = p.user + req.method,
          now = Date.now();
        if (limits.size > 1000) for (const [k, v] of limits) if (v.reset < now) limits.delete(k);
        let bucket = limits.get(key);
        if (!bucket || bucket.reset < now) {
          bucket = { reset: now + 60000, count: 0 };
          limits.set(key, bucket);
        }
        requireThat(++bucket.count <= (req.method === 'POST' ? 12 : 120), 429, 'RateLimited');
        const readKey = req.method === 'GET' ? authorizationKey(p) : undefined;
        const result = await fn(p, req);
        if (readKey && authorizationKey(await authenticate(req)) !== readKey) {
          if (req.route?.path?.startsWith('/v1/requests/:id')) throw new Failure(404, 'NotFound');
          throw new Failure(403, 'Forbidden');
        }
        if (
          req.method === 'POST' &&
          req.route?.path === '/v1/requests' &&
          (result as { dispatchAllowed?: boolean })?.dispatchAllowed
        )
          res.status(201);
        res.json(result);
      } catch (e) {
        const failure =
          e instanceof Failure
            ? e
            : e instanceof z.ZodError
              ? new Failure(400, 'InvalidInput')
              : new Failure(503, 'Unavailable');
        res
          .status(
            [400, 401, 403, 404, 409, 413, 422, 429].includes(failure.status)
              ? failure.status
              : 503,
          )
          .json({ error: failure.code });
      }
    };
  }
  if (store) {
    function confirmed(req: Request) {
      valid(req.is('application/json') && req.get('x-iacstack-action') === 'confirm');
    }
    r.post(
      '/v1/requests',
      route(async (p, req) => {
        confirmed(req);
        return registerRequest(
          store,
          p,
          repo,
          req.body,
          flow ? { client: flow(req), refresh: () => authenticate(req) } : undefined,
        );
      }),
    );
    r.post(
      '/v1/requests/:id/task',
      route(async (p, req) => {
        confirmed(req);
        permit(task);
        const id = z.uuid().parse(req.params.id);
        const audit = await auditor?.createEvent({
          eventId: 'request-task',
          severityLevel: 'high',
          meta: { actor: p.user, request: id },
        });
        try {
          const result = await associateTask(store, p, repo, id, req.body, (t) => task(req, t));
          await audit?.success();
          return result;
        } catch (e) {
          await audit?.fail({
            error: new Error(e instanceof Failure ? e.code : 'AssociationUnavailable'),
          });
          throw e;
        }
      }),
    );
    r.get(
      '/v1/requests/:id/progress',
      route((p, req) =>
        requestDetail(
          store,
          p,
          z.uuid().parse(req.params.id),
          repo,
          client,
          z.object({ child: dns.optional() }).strict().parse(req.query).child,
          task ? (id) => task(req, id) : undefined,
          flow?.(req),
        ),
      ),
    );
    r.get(
      '/v1/requests',
      route((p, req) => store.list(p, req.query)),
    );
    r.get(
      '/v1/requests/:id',
      route((p, req) =>
        requestDetail(
          store,
          p,
          z.uuid().parse(req.params.id),
          repo,
          client,
          undefined,
          task ? (id) => task(req, id) : undefined,
          flow?.(req),
        ),
      ),
    );
    r.get(
      '/v1/requests/:id/timeline',
      route((p, req) =>
        store.timeline(
          p,
          z.uuid().parse(req.params.id),
          z.coerce.number().int().positive().optional().parse(req.query.before),
        ),
      ),
    );
    r.post(
      '/v1/internal/requests',
      route(async (_p, req) => {
        permit(task && req.is('application/json'));
        return receive(
          store,
          () => authenticate(req),
          repo,
          req.body,
          (id) => task(req, id),
        );
      }),
    );
  }
  r.get(
    '/v1/proposals/:taskId',
    route(async (p, req) => {
      const id = req.params.taskId;
      permit(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id));
      return observe ? observe(p, req, id) : { state: 'unknown' };
    }),
  );
  r.get(
    '/v1/platform/:cluster/:namespace',
    route((p, req) => labCatalog(p, String(req.params.cluster), String(req.params.namespace))),
  );
  r.get(
    '/v1/fleet',
    route((p, req) => fleet(p, req.query.area)),
  );
  r.get(
    '/v1/libraries/:id/:view',
    route(async (p, req) => {
      const grant = await catalogSnapshot(selectLibrary(p, req.params.id), repo);
      const a = libraryView(grant);
      if (req.params.view === 'search') return search(a, req.query);
      if (req.params.view === 'bindings') {
        permit(a.allowed('design'));
        return { bindings: grant.config.registry.bindings };
      }
      valid(req.params.view === 'details');
      return details(a, req.query, await repo(a.scope));
    }),
  );
  r.get(
    '/v1/catalog/:cluster/:ns/:view',
    route(async (p, req) => {
      const a = p.access.find(
        (v) => v.scope.cluster === req.params.cluster && v.scope.namespace === req.params.ns,
      );
      permit(a && (permitsArea(a, 'studio') || permitsArea(a, 'catalog')));
      if (req.params.view === 'bindings') permit(a.allowed('design'));
      const c = await client(a);
      await authorizeCatalog(c);
      if (req.params.view === 'search') return search(a, req.query);
      if (req.params.view === 'bindings') {
        permit(a.allowed('design'));
        return { bindings: a.scope.catalog?.registry?.bindings };
      }
      valid(req.params.view === 'details');
      return details(a, req.query, await repo(a.scope));
    }),
  );
  r.post(
    '/v1/catalog/:action',
    route(async (p, req) => {
      valid(req.is('application/json') && req.get('x-iacstack-action') === 'confirm');
      // The new authoring model must never fall through to the legacy renderer.
      if (req.body?.model === 'composition') {
        if (!store || req.params.action !== 'preview' || !p.access.some((a) => a.scope.platformLab))
          throw new Failure(422, 'CompositionUnavailable');
        return confirm(store, p, req.body, repo, flow?.(req));
      }
      if (req.body && Object.hasOwn(req.body, 'catalog')) {
        valid(['preview', 'simulate'].includes(req.params.action));
        if (req.params.action === 'preview' && tracked(p, req.body)) {
          supported(store);
          return confirm(store, p, req.body, repo, flow?.(req));
        }
        return libraryPreview(p, req.body, repo, req.params.action === 'simulate');
      }
      const a = p.access.find(
        (v) => v.scope.cluster === req.body.cluster && v.scope.namespace === req.body.namespace,
      );
      permit(a && (permitsArea(a, 'studio') || permitsArea(a, 'catalog')));
      if (req.params.action === 'simulate' || req.body.mode === 'design')
        permit(a.allowed('design'));
      if (req.body.mode === 'consume') permit(a.allowed('consume'));
      const c = await client(a);
      await authorizeCatalog(c);
      const scm = await repo(a.scope);
      if (req.params.action === 'simulate') return simulate(a, req.body, scm);
      valid(req.params.action === 'preview');
      return catalogPreview(a, req.body, scm);
    }),
  );
  r.get(
    '/v1/golden/:cluster/:ns',
    route(async (p, req) => {
      const a = p.access.find(
        (v) => v.scope.cluster === req.params.cluster && v.scope.namespace === req.params.ns,
      );
      permit(a?.allowed('fleet') && a);
      return form(a, req.query, repo);
    }),
  );
  r.post(
    '/v1/golden/preview',
    route(async (p, req) => {
      valid(req.is('application/json') && req.get('x-iacstack-action') === 'confirm');
      const payload = goldenInput.parse(req.body);
      const a = destination(p.access, payload);
      permit(a.allowed('fleet'));
      return preview(await client(a), payload, await repo(a.scope));
    }),
  );
  r.all(
    '/v1/:cluster/:ns/:stack/:uid/:operation',
    route(async (p, req) => {
      const { cluster, ns, stack, uid, operation } = params.parse(req.params);
      const a = p.access.find((v) => v.scope.cluster === cluster && v.scope.namespace === ns);
      if (operation === 'commands') {
        supported(auditor);
        const correlationId = randomUUID();
        req.res?.set('X-Request-Id', correlationId);
        const parsed = input.safeParse(req.body);
        const event = await auditor.createEvent({
          eventId: 'stack-command',
          severityLevel: 'high',
          meta: {
            actor: p.user,
            correlationId,
            cluster,
            namespace: ns,
            stack,
            stackUID: uid,
            action: parsed.data?.action ?? 'invalid',
            ...(parsed.data?.action === 'decide' ? { decision: parsed.data.decision } : {}),
          },
        });
        let identity: string | undefined;
        let result: Awaited<ReturnType<typeof execute>>;
        try {
          permit(a?.allowed('detail') && a);
          valid(
            req.method === 'POST' &&
              req.is('application/json') &&
              req.get('x-iacstack-action') === 'confirm' &&
              parsed.success,
          );
          const c = await client(a);
          identity = c.grant.identity;
          if (store && parsed.data.action === 'decide')
            await store.independent(p.user, cluster, ns, stack);
          requireThat((await readStack(c, stack)).stack.metadata.uid === uid);
          result = await execute(c, stack, parsed.data);
        } catch (error) {
          await event.fail({
            error: new Error(error instanceof Failure ? error.code : 'Unavailable'),
            meta: identity ? { identity } : {},
          });
          throw error;
        }
        try {
          await event.success({
            meta: {
              identity,
              resourceUID: result.uid,
              ...('sequence' in result ? { sequence: result.sequence } : {}),
            },
          });
        } catch {
          throw new Failure(503, 'OutcomeUnknown');
        }
        return result;
      }
      permit(a?.allowed('detail') && a);
      valid(req.method === 'GET');
      if (operation === 'review')
        permit(a.allowed('review') && a.allowed('artifact') && a.allowed('execution'));
      if (operation === 'logs' || operation === 'artifact')
        permit(a.allowed(operation) && a.allowed('execution'));
      if (operation === 'steps') permit(a.allowed('execution'));
      if (operation === 'history') permit(a.allowed('history') && a.allowed('execution'));
      if (operation === 'requests') permit(a.allowed('requests'));
      const abort = new AbortController();
      req.res?.once('close', () => abort.abort());
      const c = await client(a, abort.signal);
      const { stack: s, execution, rawSpec } = await readStack(c, stack);
      requireThat(s.metadata.uid === uid);
      switch (operation) {
        case 'trace':
          return trace(c, s, rawSpec, repo);
        case 'policy':
          permit(c.allowed('execution') && c.allowed('artifact'));
          return { rules: await policyReport(c, s) };
        case 'status':
          return detail(c, s, execution, rawSpec);
        case 'retry':
          const detected = await discover(c);
          supported(detected === controllerVersion || isNative(detected));
          return readRetry(c, s, receipt.parse(req.query));
        case 'requests':
          return records(c, s);
        case 'history':
          return history(c, s);
        case 'review':
          permit(allowedOperation(c, s, await discover(c), 'review'));
          return review(c, s, currentGate(s));
        case 'steps':
          return steps(c, s, dns.parse(req.query.workflow));
        case 'logs':
        case 'artifact':
          return evidence(
            c,
            s,
            dns.parse(req.query.workflow),
            dns.parse(req.query.node),
            operation === 'artifact' ? label.parse(req.query.name) : undefined,
          );
      }
    }),
  );
  const invalid: express.ErrorRequestHandler = (_err, _req, res, _next) => {
    res.status(400).json({ error: 'InvalidInput' });
  };
  r.use(invalid);
  return r;
}
