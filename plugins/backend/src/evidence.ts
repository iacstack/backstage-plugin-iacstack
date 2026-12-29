import { verifyInline } from './argoInline';
import { createHash } from 'node:crypto';
import { tasksFor, taskLog, publishedReview } from './tekton';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  code,
  digest,
  dns,
  hash,
  label,
  metadata,
  requireThat,
  Stack,
  summary,
  Failure,
} from './contract';
import { Client, list, permit, supported } from './access';

const params = z.object({
  parameters: z.array(z.object({ name: z.string(), value: z.string().optional() })).default([]),
  artifacts: z.array(z.object({ name: z.string() })).default([]),
});
const node = z.object({
  id: dns,
  type: z.string(),
  displayName: z.string().optional(),
  templateName: z.string().optional(),
  phase: z.string().optional(),
  startedAt: z.string().nullish(),
  finishedAt: z.string().nullish(),
  inputs: params.optional(),
  outputs: params.optional(),
});
const workflowSchema = z.object({
  metadata,
  spec: z.object({
    arguments: params,
    workflowTemplateRef: z
      .object({ name: label, clusterScope: z.literal(false).optional() })
      .optional(),
    serviceAccountName: label,
  }),
  status: z.object({
    phase: z.string().optional(),
    startedAt: z.string().nullish(),
    finishedAt: z.string().nullish(),
    nodes: z.record(z.string(), node).nullish(),
    outputs: params.optional(),
  }),
});
const envelope = z.object({
  workflow: dns,
  intentHash: digest,
  intent: z.object({
    namespace: label,
    stack: dns,
    uid: z.string(),
    runRequest: z.object({ name: dns, uid: z.string() }).optional(),
  }),
});
type Workflow = z.infer<typeof workflowSchema>;
function bound(s: Stack, raw: unknown, namespace: string) {
  const w = workflowSchema.parse(raw),
    m = w.metadata,
    l = m.labels,
    p = w.spec.arguments.parameters;
  requireThat(
    m.namespace === namespace &&
      !m.deletionTimestamp &&
      l?.['iacstack.io/stack-uid'] === s.metadata.uid &&
      l['iacstack.io/workflow'] === 'iacstack' &&
      l['iacstack.io/stack-namespace'] === s.metadata.namespace &&
      (l['iacstack.io/stack-name'] ?? m.annotations?.['iacstack.io/stack-name']) ===
        s.metadata.name &&
      p.length === 1 &&
      p[0].value,
  );
  const e = envelope.parse(JSON.parse(p[0].value));
  requireThat(
    e.workflow === m.name &&
      e.intent.uid === s.metadata.uid &&
      e.intent.stack === s.metadata.name &&
      e.intent.namespace === s.metadata.namespace,
  );
  const x = s.status.execution;
  if (m.uid === x?.workflowUID)
    requireThat(
      m.name === x.workflow &&
        m.namespace === x.integration?.namespace &&
        e.intentHash === x.intentHash,
    );
  const hint = m.annotations?.['iacstack.io/native-binding'];
  const current = m.uid === x?.workflowUID;
  const reference = w.spec.workflowTemplateRef;
  if (reference) {
    requireThat(hint === undefined && (!current || x?.integration?.registration === undefined));
    return { w: { ...w, template: reference.name }, e };
  }
  const template = verifyInline(s, raw, hint, current, namespace, m.name, e.intentHash);
  return { w: { ...w, template }, e };
}
function path(namespace: string) {
  return '/apis/argoproj.io/v1alpha1/namespaces/' + label.parse(namespace) + '/workflows';
}
export function current(s: Stack) {
  const x = s.status.execution;
  if (!x) return;
  const claim = s.status.claim;
  return {
    uid: x.workflowUID,
    name: x.workflow,
    namespace: x.integration?.namespace,
    sequence: x.sequence,
    attempt: x.attempt,
    trigger: code(x.trigger),
    phase: code(x.phase),
    closure: code(x.closure),
    observationEnded: x.observationEndedAt,
    scheduled: x.scheduledAt,
    finished: x.finishedAt,
    result: code(x.result),
    reason: code(x.reason),
    revision: code(x.resolvedSource?.reference),
    approval: code(x.approvalState),
    policy: summary(s).policy,
    grant: !!x.authorization,
    claim:
      !!claim &&
      !!x.authorization &&
      claim.authorization === x.authorization &&
      claim.workflow === x.workflow &&
      claim.intentHash === x.intentHash,
  };
}
export async function history(c: Client, s: Stack) {
  permit(c.allowed('history') && c.allowed('execution'));
  const attempts = [],
    x = current(s);
  let partial = !c.scope.workflowNamespaces.length;
  for (const ns of c.scope.workflowNamespaces) {
    try {
      const page = await list(c.call, path(ns), 'iacstack.io/stack-uid=' + s.metadata.uid);
      partial ||= page.partial;
      for (const raw of page.items) {
        try {
          const { w, e } = bound(s, raw, ns),
            { uid, name } = w.metadata;
          attempts.push({
            uid,
            name,
            namespace: ns,
            started: w.status.startedAt,
            finished: w.status.finishedAt,
            executor: code(w.status.phase),
            ...(c.allowed('requests') ? { request: e.intent.runRequest?.name } : {}),
            ...(uid === x?.uid ? x : {}),
          });
        } catch {
          partial = true;
        }
      }
    } catch {
      partial = true;
    }
  }
  if (x && !attempts.some((a) => a.uid === x.uid)) attempts.push({ ...x, unavailable: true });
  return { attempts, partial };
}
export async function workflow(c: Client, s: Stack, uid: string) {
  permit(c.allowed('execution'));
  const x = s.status.execution;
  supported(x?.workflowUID !== uid || !x.integration?.engine || x.integration.engine === 'argo');
  const ref =
    x?.workflowUID === uid
      ? { namespace: x.integration?.namespace, name: x.workflow }
      : (await history(c, s)).attempts.find((a) => a.uid === uid);
  supported(ref?.name && ref.namespace && c.scope.workflowNamespaces.includes(ref.namespace));
  const { w } = bound(
    s,
    await c.call(path(ref.namespace) + '/' + dns.parse(ref.name)),
    ref.namespace,
  );
  requireThat(w.metadata.uid === uid);
  supported(w.status.nodes);
  return w;
}
export async function steps(c: Client, s: Stack, uid: string) {
  if (
    s.status.execution?.workflowUID === uid &&
    s.status.execution?.integration?.engine === 'tekton'
  ) {
    const tasks = await tasksFor(c, s, uid);
    return tasks.map(({ id, name, type, phase, started, finished, logs }) => ({
      id,
      name,
      type,
      phase,
      started,
      finished,
      logs,
      artifacts: [],
    }));
  }
  const w = await workflow(c, s, uid);
  return Object.entries(w.status.nodes ?? {})
    .filter(([id, n]) => id === n.id)
    .map(([id, n]) => ({
      id,
      name: code(n.displayName) ?? code(n.templateName) ?? id,
      type: code(n.type),
      phase: code(n.phase),
      started: n.startedAt,
      finished: n.finishedAt,
      logs: !!(
        c.allowed('logs') &&
        n.type === 'Pod' &&
        n.templateName &&
        c.scope.publishedLogs.includes(n.templateName)
      ),
      artifacts:
        c.argo && c.allowed('artifact')
          ? n.outputs?.artifacts.map((a) => a.name).filter((a) => c.scope.artifacts.includes(a))
          : [],
    }));
}
function safeText(raw: unknown) {
  const content = z.string().min(1).parse(raw);
  if (Buffer.byteLength(content) > 256 * 1024) throw new Failure(413, 'EvidenceTooLarge');
  // OpenTofu prints this exact disabled boolean in Kubernetes ServiceAccount plans.
  // Only exclude the full line from marker scanning. Digest and display use original bytes.
  const forScan = content.replace(
    /^[ \t]*\+[ \t]+automount_service_account_token[ \t]*=[ \t]*false[ \t]*$/gm,
    '',
  );
  // Publication is opt-in. Refuse the entire payload on sensitive or active markers.
  supported(
    !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]|<\s*(?:!doctype|html|script|iframe|svg|img|object|embed)|-----BEGIN|bearer\s|(?:password|secret|access.?key|api.?key|authorization|token|private.?key|tfstate|X-Amz-Signature)["']?\s*[:=]|(?:AKIA|ASIA)[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.|(?:gh[pousr]_|github_pat_|glpat-)[\w-]{12,}|https?:\/\/[^\s/]+:[^\s/]+@/i.test(
      forScan,
    ),
  );
  return content;
}
async function artifact(c: Client, w: Workflow, id: string, name: string) {
  permit(c.allowed('artifact') && c.scope.artifacts.includes(name));
  supported(c.argo);
  const n = w.status.nodes?.[id],
    m = w.metadata;
  requireThat(n?.id === id && n.outputs?.artifacts.filter((a) => a.name === name).length === 1);
  return safeText(
    await c.argo(
      '/artifact-files/' +
        m.namespace +
        '/workflows/' +
        m.name +
        '/' +
        dns.parse(id) +
        '/outputs/' +
        label.parse(name),
      'GET',
      undefined,
      true,
    ),
  );
}
const pod = z.object({
  metadata: z.object({
    name: dns,
    uid: z.string(),
    annotations: z.record(z.string(), z.string()),
    ownerReferences: z.array(
      z.object({
        kind: z.string(),
        name: dns,
        uid: z.string(),
        controller: z.boolean().optional(),
      }),
    ),
  }),
});
export async function evidence(c: Client, s: Stack, uid: string, id: string, name?: string) {
  if (
    s.status.execution?.workflowUID === uid &&
    s.status.execution?.integration?.engine === 'tekton'
  ) {
    supported(!name);
    const content = safeText(await taskLog(c, s, uid, id));
    supported(Buffer.byteLength(content) <= 49152);
    return { content, truncated: false };
  }
  const w = await workflow(c, s, uid),
    m = w.metadata,
    n = w.status.nodes?.[id];
  requireThat(n?.id === id);
  let content,
    truncated = false;
  if (name) content = await artifact(c, w, id, name);
  else {
    permit(
      c.allowed('logs') &&
        n.type === 'Pod' &&
        n.templateName &&
        c.scope.publishedLogs.includes(n.templateName),
    );
    const base = '/api/v1/namespaces/' + m.namespace + '/pods';
    const belongs = (p: z.infer<typeof pod>) =>
      p.metadata.annotations['workflows.argoproj.io/node-id'] === id &&
      p.metadata.ownerReferences.some(
        (r) => r.kind === 'Workflow' && r.controller && r.uid === uid && r.name === m.name,
      );
    const page = await list(c.call, base, 'workflows.argoproj.io/workflow=' + m.name);
    const pods = page.items.map((p) => pod.parse(p)).filter(belongs);
    requireThat(!page.partial && pods.length === 1, 404, 'Unavailable');
    const path = base + '/' + pods[0].metadata.name;
    content = safeText(
      await c.call(
        path + '/log?container=main&tailLines=161&limitBytes=49153',
        'GET',
        undefined,
        true,
      ),
    );
    // Ask for one extra byte and line. Do not expose partial UTF-8 or a cut line.
    if (Buffer.byteLength(content) > 49152) {
      const bytes = Buffer.from(content).subarray(0, 49152);
      content = bytes.subarray(0, bytes.lastIndexOf(10) + 1).toString('utf8');
      truncated = true;
    }
    const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    if (lines.length > 160) {
      content = lines.slice(-160).join('');
      truncated = true;
    }
    const after = pod.parse(await c.call(path));
    requireThat(belongs(after) && after.metadata.uid === pods[0].metadata.uid);
  }
  requireThat((await workflow(c, s, uid)).metadata.resourceVersion === m.resourceVersion);
  const report = name ? reportView(c, s, uid, name, content) : undefined;
  return { content, truncated, ...(report ? { report } : {}) };
}
export type Gate = NonNullable<NonNullable<Stack['status']['execution']>['approval']>;
export async function review(c: Client, s: Stack, g: Gate) {
  permit(c.allowed('review'));
  const x = s.status.execution,
    integration = x?.integration;
  const target = c.grant.targets.find(
    (t) => t.name === s.metadata.name && t.workflow === s.spec.workflowRef?.name,
  );
  permit(
    target &&
      Object.entries(target.values).every(([key, allowed]) => {
        const value = x?.intent?.inputs?.[key];
        return typeof value === 'string' && allowed.includes(value);
      }),
  );
  if (integration?.engine === 'tekton') {
    const content = await publishedReview(c, s, g);
    return reviewReceipt(c, s, g, content);
  }
  supported(
    integration?.approvalRequest && integration.templateRef && integration.serviceAccountName,
  );
  const w = await workflow(c, s, g.workflowUID),
    gate = w.status.nodes?.[g.nodeID];
  const values = gate?.inputs?.parameters.filter((p) => p.name === 'iacstack-approval-request');
  requireThat(
    w.spec.serviceAccountName === integration.serviceAccountName &&
      w.template === integration.templateRef &&
      (w.spec.workflowTemplateRef !== undefined ||
        (g.workflowUID === x?.workflowUID &&
          w.template === s.spec.workflowRef?.name &&
          !!g.preview)) &&
      gate?.id === g.nodeID &&
      gate.type === 'Suspend' &&
      gate.phase === 'Running' &&
      values?.length === 1 &&
      values[0].value &&
      w.status.outputs?.parameters.filter(
        (p) => p.name === integration.approvalRequest && p.value === values[0].value,
      ).length === 1,
  );
  const a = JSON.parse(values[0].value);
  requireThat(
    isDeepStrictEqual(a.preview, g.preview) &&
      a.planID === g.planID &&
      a.workflow === g.workflow &&
      a.intentHash === g.intentHash &&
      a.artifact === g.artifact &&
      Date.parse(a.expiresAt) === Date.parse(g.expiresAt) &&
      hash(a.required ?? []) === hash(g.required),
  );
  const content = await artifact(c, w, g.artifactNodeID, g.artifact);
  if (g.preview)
    requireThat(
      g.preview.workflowUID === w.metadata.uid &&
        Buffer.byteLength(content) === g.preview.size &&
        createHash('sha256').update(content, 'utf8').digest('hex') === g.preview.sha256,
      409,
      'ReviewChanged',
    );
  requireThat(
    (await workflow(c, s, g.workflowUID)).metadata.resourceVersion === w.metadata.resourceVersion,
  );
  return reviewReceipt(c, s, g, content);
}
function reviewReceipt(c: Client, s: Stack, g: Gate, content: string) {
  return {
    content,
    verified: !!g.preview,
    planID: g.planID,
    required: g.required,
    expires: g.expiresAt,
    gate: g.nodeID,
    workflow: g.workflowUID,
    receipt: hash([
      c.grant.user,
      c.scope.cluster,
      s.metadata.uid,
      s.metadata.resourceVersion,
      g,
      content,
    ]),
  };
}
const counter = z.number().int().nonnegative().max(10000000);
const binding = { version: z.literal('v1'), stackUID: z.string(), workflowUID: z.string() };
const reportSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...binding,
      kind: z.literal('plan'),
      add: counter,
      change: counter,
      replace: counter,
      destroy: counter,
    })
    .strict(),
  z
    .object({
      ...binding,
      kind: z.literal('policy'),
      decision: z.enum(['Deny', 'RequireApproval', 'AutoApply']),
      rules: z
        .array(
          z
            .object({
              id: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
              severity: z.enum(['info', 'low', 'medium', 'high', 'critical']),
            })
            .strict(),
        )
        .max(48),
    })
    .strict(),
]);
export function reportView(c: Client, s: Stack, uid: string, name: string, content: string) {
  const published = c.scope.reports;
  if (
    !published ||
    !c.allowed('execution') ||
    !c.allowed('artifact') ||
    !c.scope.artifacts.includes(name) ||
    !Object.values(published).includes(name)
  )
    return;
  try {
    const data = reportSchema.parse(JSON.parse(content));
    if (
      published[data.kind] !== name ||
      data.stackUID !== s.metadata.uid ||
      data.workflowUID !== uid
    )
      return;
    if (
      data.kind === 'policy' &&
      (summary(s).policy !== data.decision || s.status.execution?.workflowUID !== uid)
    )
      return;
    return data;
  } catch {
    return;
  }
}
export async function policyReport(c: Client, s: Stack) {
  const name = c.scope.reports?.policy,
    uid = s.status.execution?.workflowUID;
  if (
    !uid ||
    !name ||
    summary(s).policy === 'Unknown' ||
    !c.allowed('artifact') ||
    !c.allowed('execution')
  )
    return;
  const nodes = (await steps(c, s, uid)).filter((t) => t.artifacts?.includes(name));
  if (nodes.length !== 1) return;
  const { report } = await evidence(c, s, uid, nodes[0].id, name);
  if (report?.kind === 'policy') return report.rules;
}
