import { operationalStatus } from './operationalStatus';
import { isDeepStrictEqual as equal } from 'node:util';
import { z } from 'zod';
import {
  can,
  nativeFamilies,
  permit,
  resources,
  supported,
  type Client,
  type Scope,
} from './access';
import {
  apiVersion,
  digest,
  dualServedStack,
  hash,
  requireThat,
  stackRef,
  summary,
  type Stack,
} from './contract';
import { fingerprint, type attribution, type FlowRecord } from './flow';
import { platformCapabilities, platformDiscovery } from './platform';
import { projection } from './projection';
import type { ordinaryProfile } from './ordinaryProfile';

type Profile = z.infer<typeof ordinaryProfile>;
type Claim = z.infer<typeof attribution>['admissions'][number];

// An optional merge is a separate host observation. A stale or missing
// observation contributes nothing. A contradiction invalidates attribution.
export function ordinaryReview(
  fact: z.infer<typeof attribution>,
  row: { source: string; task: string },
  flow: FlowRecord,
  number: number | undefined,
  files: { path: string; digest: string }[],
) {
  const r = fact.review!;
  if (
    fact.task !== row.task ||
    (number && number !== r.number) ||
    (r.approval && r.approvedHead !== r.head)
  )
    return 'conflict';
  const merge = r.merge;
  if (!merge) return;
  if (
    r.approval !== 'approved' ||
    merge.head !== r.head ||
    Date.parse(merge.at) > Date.parse(r.at) ||
    fact.admissions.some((a) => a.ordinary?.revision !== merge.commit)
  )
    return 'conflict';
  const integrated = fact.admissions[0]?.ordinary?.integrated;
  if (!integrated) return;
  if (
    !number ||
    fact.admissions.length !== files.length ||
    fact.admissions.some(
      (a) =>
        a.ordinary?.installation !== flow.observation ||
        a.ordinary?.source !== row.source ||
        !files.some((f) => f.path === a.ordinary?.path && f.digest === a.digest) ||
        !equal(a.ordinary?.integrated, integrated),
    ) ||
    integrated.head !== r.head ||
    integrated.number !== r.number ||
    integrated.commit !== merge.commit ||
    integrated.base !== r.base ||
    integrated.target !==
      flow.host + '/' + flow.owner + '/' + flow.repository + '@' + flow.branch ||
    integrated.files !== fingerprint(files.sort((a, b) => a.path.localeCompare(b.path)))
  )
    return 'conflict';
  return 'verified';
}

export function installation(s: Scope, tenant: string, catalog: string, destination: string) {
  const p = s.ordinaryStackLab;
  supported(p && p.tenant === tenant && p.catalog === catalog && p.destination === destination);
  const { issued, expires, ...identity } = p;
  const now = Date.now();
  supported(
    Date.parse(issued) <= now &&
      now < Date.parse(expires) &&
      Date.parse(expires) - Date.parse(issued) <= 3600000 &&
      s.deployment.version === (p.profile === 'kind-091' ? 'v0.9.1' : 'v0.9.0') &&
      s.deployment.image?.endsWith('@sha256:' + p.artifacts.controllerManifest),
  );
  return fingerprint([s.cluster, s.namespace, s.api, s.deployment, identity]);
}

const discovery = z.object({
  groupVersion: z.string(),
  resources: z.array(
    z.object({
      name: z.string(),
      kind: z.string(),
      namespaced: z.boolean(),
      verbs: z.array(z.string()),
    }),
  ),
});
async function allowed(
  c: Client,
  namespace: string,
  group: string,
  resource: string,
  name: string,
) {
  const result = await can(c, 'get', resource, name, group, namespace);
  return result.allowed && !result.denied && !result.evaluationError;
}

// Group metadata and the published lease are necessary but insufficient.
// Exported separately to exercise the real publisher without a fake Deployment.
export async function ordinaryDiscovery(
  c: Client,
  pin: Pick<Profile, 'capabilitiesUID' | 'configRevision'>,
) {
  for (const version of [apiVersion, 'iacstack.io/v1beta1']) {
    const result = discovery.parse(await c.call('/apis/' + version));
    const top = result.resources.filter((r) => !r.name.includes('/'));
    supported(result.groupVersion === version && top.length === Object.keys(nativeFamilies).length);
    for (const [name, kind] of Object.entries(nativeFamilies)) {
      const matches = top.filter((r) => r.name === name);
      supported(
        matches.length === 1 &&
          matches[0].kind === kind &&
          matches[0].namespaced &&
          (name !== resources.stack || matches[0].verbs.includes('get')),
      );
    }
  }
  const { caps } = await platformDiscovery(
    {
      namespace: c.scope.deployment.namespace,
      capabilitiesUID: pin.capabilitiesUID,
      configRevision: pin.configRevision,
      audience: 'unused',
      read091: c.scope.ordinaryStackLab?.profile === 'kind-091',
      pins: [],
    },
    {
      allowed: (ns, name) => allowed(c, ns, '', 'configmaps', name),
      get: (path) => c.call(path),
    },
  );
  z.object({
    composition: z.literal('disabled'),
    catalog: z.literal('disabled'),
    outputContracts: z.literal('v2'),
  }).parse(caps);
  return caps;
}

export async function checkOrdinaryDeployment(c: Client, p: Profile) {
  const d = c.scope.deployment;
  permit(await allowed(c, d.namespace, 'apps', 'deployments', d.name));
  const count = z.number().int().positive().safe();
  const live = z
    .object({
      apiVersion: z.literal('apps/v1'),
      kind: z.literal('Deployment'),
      metadata: z.object({
        name: z.literal(d.name),
        namespace: z.literal(d.namespace),
        uid: z.literal(p.deploymentUID),
        generation: z.literal(p.deploymentGeneration),
        deletionTimestamp: z.never().optional(),
      }),
      spec: z.object({
        replicas: count,
        template: z.object({
          spec: z.object({
            containers: z.tuple([
              z.object({ name: z.literal('controller'), image: z.literal(d.image!) }),
            ]),
          }),
        }),
      }),
      status: z.object({
        observedGeneration: z.literal(p.deploymentGeneration),
        replicas: count,
        updatedReplicas: count,
        readyReplicas: count,
        availableReplicas: count,
        unavailableReplicas: z.literal(0).optional(),
        terminatingReplicas: z.literal(0).optional(),
      }),
    })
    .parse(await c.call('/apis/apps/v1/namespaces/' + d.namespace + '/deployments/' + d.name));
  const v = live.status;
  supported(
    [v.replicas, v.updatedReplicas, v.readyReplicas, v.availableReplicas].every(
      (n) => n === live.spec.replicas,
    ),
  );
}

const time = z.iso.datetime({ offset: true });
const evidence = z.object({
  result: z.object({ outcome: z.string().optional() }).optional(),
  resolvedSource: z.object({ reference: z.string(), binding: z.string().min(1) }).optional(),
  execution: z.object({
    workflowRef: z.literal('governed'),
    invalidExecution: z.literal(false).optional(),
    invalidContract: z.literal(false).optional(),
    cancelling: z.literal(false).optional(),
    retryRequest: z.never().optional(),
    runRequest: z.never().optional(),
    intent: z
      .object({
        deleting: z.literal(false),
        sourceRef: z.unknown(),
        workflowRef: z.unknown(),
        inputs: z.unknown(),
        runRequest: z.never().optional(),
      })
      .passthrough(),
    integration: z.unknown(),
    approval: z.unknown().optional(),
    approvalDeliveredAt: time.optional(),
    approvalExpected: z.boolean().optional(),
    grant: z
      .object({
        id: digest,
        token: digest,
        expiresAt: time,
        policy: z.union([z.literal(''), digest]),
      })
      .optional(),
    resolvedSource: z.object({ reference: z.string(), binding: z.string().min(1) }).optional(),
  }),
  claim: z.object({ uid: z.uuid(), grantID: digest, acceptedAt: time }).optional(),
});

type Evidence = z.infer<typeof evidence>;
function governance(s: Stack, facts: Evidence) {
  const x = s.status.execution!,
    g = x.approval,
    raw = facts.execution;
  const waiting = x.phase === 'Waiting' && !x.finishedAt;
  if (!g) {
    requireThat(
      raw.approval === undefined &&
        !x.approvalState &&
        !x.acceptedApproval &&
        !x.reviewBinding &&
        !raw.approvalDeliveredAt &&
        !x.authorization &&
        !facts.claim &&
        !raw.grant,
    );
    return;
  }
  requireThat(
    raw.approvalExpected &&
      g.preview &&
      g.preview.sha256 !== g.planID &&
      g.preview.workflowUID === x.workflowUID &&
      g.workflowUID === x.workflowUID &&
      g.workflow === x.workflow &&
      g.intentHash === x.intentHash &&
      g.recordName === 'approval-' + hash([s.metadata.uid, x.workflowUID, g.nodeID, g.planID]),
  );
  const b = z
    .object({
      version: z.literal('v1'),
      stackUID: z.literal(s.metadata.uid),
      observedGeneration: z.literal(s.metadata.generation),
      sequence: z.literal(x.sequence!),
      workflowUID: z.literal(x.workflowUID!),
      nodeID: z.literal(g.nodeID),
      planID: z.literal(g.planID),
      expiresAt: time,
      state: z.string(),
      reason: z.string(),
    })
    .parse(x.reviewBinding);
  const expires = Date.parse(g.expiresAt);
  requireThat(Date.parse(b.expiresAt) === expires);
  if (x.approvalState === 'Delivered' || x.approvalState === 'Accepted') {
    const a = z
      .object({
        recordName: z.literal(g.recordName),
        recordUID: z.uuid(),
        decision: z.enum(['Approve', 'Reject']),
        workflowUID: z.literal(x.workflowUID!),
        nodeID: z.literal(g.nodeID),
        planID: z.literal(g.planID),
        reviewDigest: z.literal(g.preview.sha256),
      })
      .parse(x.acceptedApproval);
    if (x.approvalState === 'Delivered') {
      const delivered = Date.parse(raw.approvalDeliveredAt ?? '');
      requireThat(
        !g.pending &&
          delivered < expires &&
          delivered <= Date.now() &&
          b.state === 'Invalid' &&
          ['Closed', 'Expired'].includes(b.reason),
      );
      if (a.decision === 'Approve') return 'Approved';
      return 'Rejected';
    }
  } else requireThat(!x.acceptedApproval || x.approvalState === 'Expired');
  requireThat(!raw.approvalDeliveredAt && !x.authorization && !facts.claim && !raw.grant);
  if (x.approvalState === 'Expired') {
    requireThat(expires <= Date.now() && b.state === 'Invalid' && b.reason === 'Expired');
    return 'Expired';
  }
  requireThat(
    waiting &&
      g.pending &&
      b.state === 'Current' &&
      b.reason === 'Bound' &&
      expires > Date.now() &&
      summary(s).reason === 'Waiting' &&
      ['Pending', 'Accepted'].includes(x.approvalState ?? ''),
  );
  return x.approvalState === 'Accepted' ? 'Decision accepted' : 'Pending';
}

function checkClaim(s: Stack, facts: Evidence, decision?: string) {
  const x = s.status.execution!,
    g = facts.execution.grant,
    claim = facts.claim,
    c = s.status.claim;
  if (!x.authorization && !g && !claim) {
    requireThat(
      !['Applying', 'AuthorizationRequested'].includes(x.phase ?? '') && x.reason !== 'Verified',
    );
    return;
  }
  requireThat(
    decision === 'Approved' &&
      x.authorization &&
      x.authorization === x.approval?.planID &&
      g &&
      g.token === x.authorization &&
      summary(s).policy !== 'Deny',
  );
  if (!claim) {
    requireThat(x.phase === 'AuthorizationRequested' && Date.parse(g.expiresAt) > Date.now());
    return;
  }
  const accepted = Date.parse(claim.acceptedAt);
  requireThat(
    c &&
      c.workflowUID === x.workflowUID &&
      c.workflow === x.workflow &&
      c.intentHash === x.intentHash &&
      c.authorization === x.authorization &&
      g.id === claim.grantID &&
      accepted >= Date.parse(facts.execution.approvalDeliveredAt!) &&
      accepted < Date.parse(g.expiresAt) &&
      accepted <= Date.now() &&
      (x.phase === 'Applying' || !!x.finishedAt),
  );
}

function current(c: Client, raw: unknown, claim: Claim, p: Profile) {
  const link = claim.ordinary!;
  const wire = z
    .object({ apiVersion: z.literal(apiVersion), spec: z.unknown(), status: z.unknown() })
    .parse(raw);
  requireThat(fingerprint(wire.spec) === claim.admittedSpec);
  const s = dualServedStack.parse(raw),
    m = s.metadata,
    t = s.status,
    x = t.execution,
    i = x?.intent,
    k = t.capabilities;
  const active = t.conditions.filter((v) => v.status === 'True');
  requireThat(
    m.name === claim.name &&
      m.uid === claim.uid &&
      m.namespace === claim.namespace &&
      m.generation === claim.generation &&
      !m.deletionTimestamp &&
      stackRef(s).revisionAnnotation === link.revision &&
      t.observedGeneration === m.generation &&
      active.length === 1 &&
      active[0].observedGeneration === m.generation &&
      s.spec.workflowRef?.name === 'governed' &&
      s.spec.sourceRef.version === p.artifacts.moduleRevision &&
      !s.spec.suspend &&
      !s.spec.lifecycle?.destroy &&
      !s.spec.inputRefs,
  );
  if (!x?.workflowUID) {
    requireThat(
      !link.attempt &&
        !t.claim &&
        !x?.finishedAt &&
        !x?.observationEndedAt &&
        !x?.authorization &&
        !x?.runRequest &&
        !x?.retryRequest &&
        !x?.intent?.runRequest &&
        !x?.approvalState &&
        !x?.acceptedApproval &&
        !x?.approval &&
        (['ReconcilePending', 'Reconciling'].includes(active[0].type) ||
          (p.profile === 'kind-091' &&
            ['ReconcileBlocked', 'Failed', 'Idle'].includes(active[0].type))) &&
        (!x ||
          (x.phase === 'Pending' &&
            x.trigger === 'GitOps' &&
            x.sequence === 1 &&
            x.closure === 'Active')),
    );
    return { state: 'pending' };
  }
  const a = link.attempt,
    facts = evidence.parse(wire.status),
    run = facts.execution;
  requireThat(
    a &&
      x.workflowUID === a.workflowUID &&
      x.workflow === a.workflow &&
      x.intentHash === a.intentHash &&
      x.sequence === a.sequence &&
      x.trigger === 'GitOps' &&
      (x.attempt === undefined || x.attempt === 0) &&
      x.sequence === 1 &&
      !x.observationEndedAt &&
      i &&
      i.namespace === m.namespace &&
      i.stack === m.name &&
      i.uid === m.uid &&
      i.generation === m.generation &&
      i.revisionAnnotation === link.revision &&
      i.operation === 'apply' &&
      fingerprint(run.intent) === a.intent &&
      equal(run.intent.sourceRef, s.spec.sourceRef) &&
      equal(run.intent.workflowRef, s.spec.workflowRef) &&
      equal(run.intent.inputs, s.spec.inputs) &&
      k &&
      k.alias === 'governed' &&
      k.generation === m.generation &&
      k.intentHash === a.intentHash &&
      k.engine === 'argo' &&
      k.claimProtocol === 'ControllerClaimV1' &&
      k.managedApproval &&
      k.reviewDigest &&
      k.integrationHash === p.integrationHash &&
      equal(run.integration, p.integration),
  );
  if (
    run.resolvedSource ||
    facts.resolvedSource ||
    x.approvalState ||
    x.phase === 'Succeeded' ||
    x.authorization
  )
    requireThat(
      run.resolvedSource?.reference === p.artifacts.moduleRevision &&
        equal(facts.resolvedSource, run.resolvedSource),
    );
  const decision = governance(s, facts);
  checkClaim(s, facts, decision);
  const row = projection(c, s, wire.spec);
  requireThat(
    row.state !== 'unknown' &&
      row.approval === decision &&
      (decision !== 'Pending' || row.state === 'approval'),
  );
  if (x.finishedAt) {
    requireThat(
      x.closure === 'Confirmed' &&
        Date.parse(x.finishedAt) <= Date.now() &&
        active[0].reason === x.reason &&
        active[0].type === x.result &&
        (!facts.result?.outcome || facts.result.outcome === x.reason) &&
        ((row.state === 'Verified' &&
          decision === 'Approved' &&
          facts.claim &&
          run.approvalExpected) ||
          (row.state === 'No changes' && !decision && !facts.claim && !run.approvalExpected) ||
          (row.state === 'failed' && x.phase === 'Failed' && x.reason === 'ExecutionFailed') ||
          (row.state === 'blocked' &&
            ['Rejected', 'Expired'].includes(decision ?? '') &&
            ((x.phase === 'Blocked' && x.reason === 'ExecutionBlocked') ||
              (x.phase === 'Cancelled' && x.reason === 'Cancelled')))),
    );
  } else {
    requireThat(
      x.closure === 'Active' &&
        !x.result &&
        !x.reason &&
        ((active[0].type === 'ExecutionWaiting' && x.phase === 'Waiting') ||
          (active[0].type === 'Reconciling' &&
            ['Running', 'Pending', 'AuthorizationRequested', 'Applying'].includes(x.phase ?? ''))),
    );
  }
  // Never return controller evidence, plan text, claim tokens or outputs.
  return {
    state: x.phase === 'Pending' ? 'pending' : row.state,
    approval: decision,
    attempt: x.sequence,
    policy: row.policy,
    since: row.since,
  };
}

type OrdinaryObservation = {
  state: string;
  approval?: string;
  attempt?: number;
  policy?: string;
  since?: string;
  operational?: ReturnType<typeof operationalStatus>;
};
export async function observeOrdinary(
  c: Client,
  claim: Claim,
  expected: string,
): Promise<OrdinaryObservation> {
  const p = c.scope.ordinaryStackLab;
  permit(
    c.grant.provenance &&
      c.allowed('observeIntent') &&
      c.scope.sharedNamespace &&
      claim.kind === 'IaCStack' &&
      c.scope.cluster === claim.cluster &&
      c.scope.namespace === claim.namespace,
  );
  supported(
    p &&
      claim.ordinary?.installation === expected &&
      installation(c.scope, p.tenant, p.catalog, p.destination) === expected,
  );
  await checkOrdinaryDeployment(c, p);
  const caps = await ordinaryDiscovery(c, p);
  const get = () => allowed(c, claim.namespace, 'iacstack.io', resources.stack, claim.name);
  permit(await get());
  const raw = await c.call(c.base + resources.stack + '/' + claim.name);
  const ns = c.scope.deployment.namespace;
  permit(
    (await get()) &&
      (await allowed(c, ns, 'apps', 'deployments', c.scope.deployment.name)) &&
      (await allowed(c, ns, '', 'configmaps', 'iacstack-capabilities')) &&
      c.allowed('observeIntent'),
  );
  requireThat(installation(c.scope, p.tenant, p.catalog, p.destination) === expected);
  const modern = p.profile === 'kind-091';
  platformCapabilities(caps, p.configRevision, Date.now(), modern);
  const original = current(c, raw, claim, p);
  if (!modern) return original;
  const operational = operationalStatus(raw);
  if (operational.evidence !== 'Current') return { state: 'unknown', operational };
  return {
    ...original,
    operational,
    ...(['Blocked', 'Waiting for dependencies', 'Suspended', 'Waiting for window', 'Idle'].includes(
      operational.status,
    )
      ? { state: 'blocked' }
      : {}),
  };
}
