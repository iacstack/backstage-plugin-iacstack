import { supportsNativeBindings } from './versions';
import { protectedKey, canonical, validMap, inputValue, InputValue } from './native';
import { RE2JS } from 're2js';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  Stack,
  capabilities,
  boundReview,
  stackRef,
  summary,
  hash,
  slotView,
  Failure,
  requireThat,
  apiVersion,
  dns,
  digest,
  stackReader,
} from './contract';
import {
  Client,
  authorized,
  permit,
  valid,
  supported,
  resources,
  runtime,
  retryKind,
  retryResource,
  controllerVersion,
  isNative,
  checkResource,
} from './access';
import { retryConfirmation, retrySpec, retryIdentity } from './retry';
import { review } from './evidence';

const common = { snapshot: digest };
const data = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/), inputValue);
export const input = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('check'), key: z.string().uuid() }).strict(),
  z
    .object({
      ...common,
      action: z.literal('retry'),
      confirmed: z.literal(true),
      previous: retryConfirmation,
    })
    .strict(),
  z
    .object({ ...common, action: z.literal('run'), key: z.string().uuid(), overrides: data })
    .strict(),
  z
    .object({
      ...common,
      action: z.literal('reconcile'),
      slot: z
        .object({
          uid: z.string(),
          version: z.string(),
          sequence: z.number().int().nonnegative().safe(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...common,
      action: z.literal('decide'),
      decision: z.enum(['Approve', 'Reject']),
      fields: z.record(z.string(), z.string()),
      planID: digest,
      receipt: digest,
      confirmed: z.literal(true),
    })
    .strict(),
]);
export function snapshot(s: Stack) {
  return hash([stackRef(s), s.metadata.resourceVersion]);
}
export async function readStack(c: Client, name: string) {
  const version = c.scope.deployment.version;
  supported(version === controllerVersion || isNative(version));
  const raw = await c.call(c.base + resources.stack + '/' + dns.parse(name));
  const s = stackReader(version).parse(raw);
  requireThat(s.metadata.name === name && s.metadata.namespace === c.scope.namespace);
  // Preserve the original wire values for RetrySpec only. The public projection
  // deliberately omits fields and applies defaults which would change its hash.
  const execution = z
    .object({ status: z.object({ execution: z.unknown().optional() }).optional() })
    .parse(raw).status?.execution;
  return { stack: s, execution, rawSpec: z.object({ spec: z.unknown() }).parse(raw).spec };
}
function matches(rule: Stack['spec']['allowedOverrides'][string], value: string) {
  if (
    !rule ||
    !(rule.enum || rule.pattern) ||
    Array.from(value).length > (rule.maxLength ?? 256) ||
    /\p{Cc}/u.test(value)
  )
    return false;
  try {
    return (
      (!rule.enum || rule.enum.includes(value)) &&
      (!rule.pattern || RE2JS.compile(rule.pattern).matches(value))
    );
  } catch {
    return false;
  }
}
export function target(c: Client, s: Stack, runner = controllerVersion) {
  return c.grant.targets.find(
    (t) =>
      t.name === s.metadata.name &&
      t.workflow === s.spec.workflowRef?.name &&
      t.authorizedRunner === runner,
  );
}
export function options(c: Client, s: Stack, runner = controllerVersion) {
  const t = target(c, s, runner);
  permit(t);
  const values: Record<string, string[]> = {};
  // Closed inventory. Include every overridable input, even for a no-override run.
  for (const [k, rule] of Object.entries(s.spec.allowedOverrides)) {
    permit(!protectedKey.test(k) && Object.hasOwn(t.values, k) && Object.hasOwn(s.spec.inputs, k));
    permit(typeof s.spec.inputs[k] === 'string');
    values[k] = t.values[k].filter((v) => matches(rule, v));
    permit(values[k].length);
  }
  for (const k of Object.keys(t.values)) permit(Object.hasOwn(values, k));
  return values;
}
export function eligible(
  c: Client,
  s: Stack,
  version: string | undefined,
  op: 'run' | 'reconcile' | 'review' | 'decide' | 'check' | 'retry' | 'publications',
) {
  if (
    !supportsNativeBindings(version) &&
    (op === 'publications' ||
      s.spec.outputs?.length ||
      s.spec.inputRefs ||
      s.spec.executionData?.length)
  )
    return false;
  if (version === controllerVersion) return op !== 'check' && !!target(c, s) && !!capabilities(s);
  if (!isNative(version)) return false;
  const d = c.scope.deployment,
    t = target(c, s, version)?.native,
    a = s.status.capabilities,
    x = s.status.execution;
  if (
    !d?.native?.readersVerified ||
    d.version !== version ||
    !t ||
    !a ||
    !t.operations.includes(op) ||
    !d.native.integrationHashes.includes(t.integrationHash) ||
    t.uid !== s.metadata.uid ||
    t.generation !== s.metadata.generation ||
    a.generation !== t.generation ||
    a.generation !== s.status.observedGeneration ||
    a.integrationHash !== t.integrationHash ||
    a.alias !== s.spec.workflowRef?.name ||
    t.engine !== a.engine ||
    a.claimProtocol !== 'ControllerClaimV1' ||
    s.metadata.deletionTimestamp ||
    s.spec.suspend ||
    s.spec.lifecycle?.destroy
  )
    return false;
  if (op === 'retry')
    return !!(
      a.retry &&
      x?.integration &&
      (x.integration.engine ?? (x.integration.templateRef ? 'argo' : undefined)) === a.engine &&
      !!x.intentHash &&
      x.integration.controllerClaim === true &&
      x.integration.authorizationRequired !== false
    );
  if (op === 'check') return a.check && !!a.resolutionHash && summary(s).mode === 'Continuous';
  if (op === 'review' || op === 'decide')
    return !!(
      (t.engine === 'argo' ||
        (a.reviewDigest &&
          x?.integration?.engine === 'tekton' &&
          x.integration.reviewDigest &&
          x.integration.controllerClaim &&
          x.approval?.preview &&
          c.scope.tektonReviews?.filter(
            (p) =>
              p.stackUID === s.metadata.uid &&
              p.workflowUID === x.workflowUID &&
              p.planID === x.approval?.planID,
          ).length === 1)) &&
      x?.reviewBinding &&
      boundReview(s) &&
      a.managedApproval &&
      (op === 'review' || t.operations.includes('review'))
    );
  return true;
}

export function nativeOptions(c: Client, s: Stack) {
  const t = target(c, s, c.scope.deployment.version)?.native;
  permit(t && isNative(c.scope.deployment.version));
  const values: Record<string, InputValue[]> = {};
  const rules = s.spec.allowedOverrides;
  permit(Object.keys(t.values).length === Object.keys(rules).length);
  for (const [key, rule] of Object.entries(rules)) {
    permit(
      Object.hasOwn(t.values, key) &&
        Object.hasOwn(s.spec.inputs, key) &&
        !Object.hasOwn(s.spec.inputRefs ?? {}, key) &&
        !protectedKey.test(key) &&
        /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) &&
        !!rule.enum &&
        rule.pattern === undefined &&
        rule.maxLength === undefined,
    );
    const allowed = new Set(rule.enum!.map(canonical));
    const base = s.spec.inputs[key];
    values[key] = t.values[key].filter(
      (v) =>
        typeof v === typeof base &&
        Array.isArray(v) === Array.isArray(base) &&
        validMap({ [key]: v }, true) &&
        allowed.has(canonical(v)),
    );
    permit(values[key].length > 0);
  }
  return values;
}
export function runSpec(
  c: Client,
  s: Stack,
  overrides: Record<string, InputValue>,
  version = controllerVersion,
) {
  const allowed = isNative(version) ? nativeOptions(c, s) : options(c, s),
    keys = Object.keys(overrides);
  valid(validMap(overrides, true));
  for (const k of keys) permit(Object.hasOwn(allowed, k));
  for (const [k, choices] of Object.entries(allowed)) {
    const v = Object.hasOwn(overrides, k) ? overrides[k] : s.spec.inputs[k];
    permit(choices.some((choice) => canonical(choice) === canonical(v)));
  }
  return { stackRef: stackRef(s), ...(keys.length ? { runtimeOverrides: overrides } : {}) };
}
export function currentGate(s: Stack) {
  const x = s.status.execution,
    g = x?.approval,
    i = x?.intent,
    m = s.metadata;
  const native = s.status.capabilities;
  const caps =
    native?.engine === 'tekton' &&
    native.alias === s.spec.workflowRef?.name &&
    native.generation === m.generation &&
    native.claimProtocol === 'ControllerClaimV1' &&
    native.reviewDigest &&
    x?.integration?.engine === 'tekton' &&
    x.integration.controllerClaim &&
    x.integration.reviewDigest &&
    x.reviewBinding
      ? native
      : capabilities(s);
  supported(caps?.managedApproval === true);
  supported(
    x &&
      g &&
      i &&
      x.integration?.namespace &&
      x.integration.authorizationRequired !== false &&
      x.workflowUID &&
      x.intentHash,
  );
  const name = 'approval-' + hash([m.uid, x.workflowUID, g.nodeID, g.planID]);
  requireThat(
    (!caps.reviewDigest || !!g.preview) &&
      (!x.integration?.reviewDigest || !!g.preview) &&
      (!g.preview || (g.preview.workflowUID === x.workflowUID && g.preview.sha256 !== g.planID)) &&
      g.pending &&
      x.approvalState === 'Pending' &&
      !x.finishedAt &&
      x.phase === 'Waiting' &&
      i.uid === m.uid &&
      i.namespace === m.namespace &&
      i.stack === m.name &&
      i.operation === 'apply' &&
      boundReview(s) &&
      i.revisionAnnotation === stackRef(s).revisionAnnotation &&
      g.workflow === x.workflow &&
      g.intentHash === x.intentHash &&
      g.workflowUID === x.workflowUID &&
      g.recordName === name &&
      !g.required.includes('approval') &&
      new Set(g.required).size === g.required.length &&
      Date.parse(g.expiresAt) > Date.now() &&
      summary(s).policy !== 'Deny',
  );
  return g;
}
export function decisionSpec(
  s: Stack,
  planID: string,
  decision: 'Approve' | 'Reject',
  fields: Record<string, string>,
) {
  const g = currentGate(s),
    keys = Object.keys(fields);
  requireThat(planID === g.planID);
  valid(
    (decision === 'Reject' || keys.length === g.required.length) &&
      keys.every(
        (k) =>
          g.required.includes(k) &&
          fields[k].trim() &&
          Buffer.byteLength(fields[k]) <= 160 &&
          !/\p{Cc}/u.test(fields[k]),
      ),
  );
  return {
    stack: s.metadata.name,
    stackUID: s.metadata.uid,
    workflowUID: g.workflowUID,
    nodeID: g.nodeID,
    planID,
    decision,
    ...(decision === 'Approve' && g.preview ? { reviewDigest: g.preview.sha256 } : {}),
    ...(keys.length ? { fields } : {}),
  };
}
export async function immutable(
  c: Client,
  resource: string,
  kind: string,
  name: string,
  spec: unknown,
) {
  const path = c.base + resource,
    namespace = c.scope.namespace;
  let raw: unknown;
  try {
    raw = await c.call(path + '?fieldValidation=Strict', 'POST', {
      apiVersion,
      kind,
      metadata: { namespace, name },
      spec,
    });
  } catch (e) {
    if (!(e instanceof Failure) || (e.status < 500 && e.status !== 409 && e.status !== 408))
      throw e;
    try {
      raw = await c.call(path + '/' + name);
    } catch {
      throw new Failure(503, 'OutcomeUnknown');
    }
  }
  const obj = z
    .object({
      apiVersion: z.literal(apiVersion),
      kind: z.literal(kind),
      metadata: z.object({
        name: dns,
        namespace: dns,
        uid: z.string().min(1),
        deletionTimestamp: z.never().optional(),
      }),
      spec: z.unknown(),
    })
    .parse(raw);
  requireThat(
    obj.metadata.name === name &&
      obj.metadata.namespace === namespace &&
      isDeepStrictEqual(obj.spec, spec),
    409,
    'Conflict',
  );
  return { name, uid: obj.metadata.uid, state: 'Submitted' };
}
function retryOptions(c: Client, s: Stack, version: string) {
  if (isNative(version)) {
    supported(eligible(c, s, version, 'retry'));
    return nativeOptions(c, s);
  }
  supported(version === controllerVersion && capabilities(s)?.retry === true);
  return options(c, s, controllerVersion);
}
export async function prepareRetry(
  c: Client,
  s: Stack,
  execution: unknown,
  version = controllerVersion,
) {
  permit(
    c.allowed('detail') && c.allowed('execution') && c.allowed('requests') && c.allowed('retry'),
  );
  const spec = retrySpec(s, execution, retryOptions(c, s, version));
  const name = 'retry-' + spec.workflow;
  permit(
    (await authorized(c, 'create', retryResource)) &&
      (await authorized(c, 'get', retryResource, name)),
  );
  return { name, spec, previous: retryIdentity(spec) };
}
export async function execute(c: Client, name: string, raw: unknown) {
  const body = input.parse(raw);
  permit(c.allowed('detail') && c.allowed(body.action));
  const { stack: s, execution } = await readStack(c, name);
  if (body.action === 'retry') {
    const version = await runtime(c);
    supported(version === controllerVersion || isNative(version));
    requireThat(snapshot(s) === body.snapshot);
    const q = await prepareRetry(c, s, execution, version);
    requireThat(isDeepStrictEqual(q.previous, body.previous));
    const fresh = await readStack(c, name);
    requireThat(
      snapshot(fresh.stack) === body.snapshot &&
        isDeepStrictEqual(
          retrySpec(fresh.stack, fresh.execution, retryOptions(c, fresh.stack, version)),
          q.spec,
        ),
    );
    return {
      ...(await immutable(c, retryResource, retryKind, q.name, q.spec)),
      binding: q.previous.binding,
    };
  }
  const version = await runtime(c, body.action === 'check');
  if (!isNative(version)) {
    permit(target(c, s));
    supported(capabilities(s));
  }
  supported(eligible(c, s, version, body.action));
  requireThat(
    snapshot(s) === body.snapshot &&
      !s.metadata.deletionTimestamp &&
      !s.spec.suspend &&
      !s.spec.lifecycle?.destroy,
  );
  supported(['OnDemand', 'Continuous'].includes(summary(s).mode));
  if (body.action === 'check') {
    const name = 'portal-check-' + hash([c.grant.user, body.key]).slice(0, 46);
    permit(
      c.allowed('requests') &&
        (await authorized(c, 'create', checkResource)) &&
        (await authorized(c, 'get', checkResource, name)),
    );
    const fresh = (await readStack(c, s.metadata.name)).stack;
    requireThat(snapshot(fresh) === body.snapshot && eligible(c, fresh, version, 'check'));
    const { alias, intentHash, integrationHash, resolutionHash } = fresh.status.capabilities!;
    return immutable(c, checkResource, 'IaCStackCheckRequest', name, {
      operation: 'Check',
      stackRef: stackRef(fresh),
      alias,
      intentHash,
      integrationHash,
      resolutionHash,
    });
  }
  if (body.action === 'reconcile') {
    runSpec(c, s, {}, version);
    permit(await authorized(c, 'patch', resources.slot, name));
    const path = c.base + resources.slot + '/' + name;
    const v = slotView(s, await c.call(path));
    requireThat(
      v.uid === body.slot.uid &&
        v.version === body.slot.version &&
        v.sequence === body.slot.sequence,
    );
    const sequence = v.sequence + 1;
    const ops = [
      ['/metadata/uid', v.uid],
      ['/metadata/resourceVersion', v.version],
      ['/spec/stackUID', s.metadata.uid],
      ['/spec/sequence', v.sequence],
    ].map(([path, value]) => ({ op: 'test', path, value }));
    let result;
    try {
      result = slotView(
        s,
        await c.call(path + '?fieldValidation=Strict', 'PATCH', [
          ...ops,
          { op: 'replace', path: '/spec/sequence', value: sequence },
        ]),
      );
    } catch (e) {
      if (e instanceof Failure && [409, 422].includes(e.status)) throw new Failure(409, 'Stale');
      if (e instanceof Failure && e.status < 500) throw e;
      throw new Failure(503, 'OutcomeUnknown');
    }
    requireThat(result.uid === v.uid && result.sequence === sequence);
    return { state: 'Submitted', sequence, uid: v.uid };
  }
  const resource = body.action === 'run' ? resources.run : resources.approval;
  permit((await authorized(c, 'create', resource)) && (await authorized(c, 'get', resource)));
  if (body.action === 'run') {
    permit(c.allowed('requests'));
    const id = 'portal-' + hash([c.grant.user, body.key]).slice(0, 48);
    return immutable(c, resource, 'IaCStackRunRequest', id, runSpec(c, s, body.overrides, version));
  }
  permit(c.allowed('review') && c.allowed('artifact') && c.allowed('execution'));
  const g = currentGate(s);
  const checked = await review(c, s, g);
  requireThat(body.receipt === checked.receipt);
  const { stack: fresh } = await readStack(c, name);
  requireThat(snapshot(fresh) === body.snapshot && eligible(c, fresh, version, 'decide'));
  return immutable(
    c,
    resource,
    'IaCStackApproval',
    g.recordName,
    decisionSpec(fresh, body.planID, body.decision, body.fields),
  );
}
