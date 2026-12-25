import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Client, permit, supported } from './access';
import { Stack, dns, id, label, requireThat, boundReview } from './contract';
import { canonical, InputValue } from './native';

const owner = z.object({
  uid: id,
  kind: z.string(),
  name: dns,
  controller: z.boolean().optional(),
  apiVersion: z.string(),
});
const meta = z.object({
  name: dns,
  namespace: label,
  uid: id,
  deletionTimestamp: z.nullish(z.string()),
  ownerReferences: z.array(owner).default([]),
  labels: z.record(z.string(), z.string()).default({}),
  annotations: z.record(z.string(), z.string()).default({}),
});
const ref = z.object({
  kind: z.enum(['TaskRun', 'CustomRun']),
  apiVersion: z.string(),
  name: dns,
  pipelineTaskName: label,
  uid: id.optional(),
});
const pipeline = z.object({
  apiVersion: z.literal('tekton.dev/v1'),
  kind: z.literal('PipelineRun'),
  metadata: meta,
  spec: z.object({
    status: z.string().optional(),
    taskRunTemplate: z.object({ serviceAccountName: dns }),
    pipelineSpec: z.record(z.string(), z.unknown()),
  }),
  status: z.object({
    childReferences: z.array(ref).min(1).max(64),
    completionTime: z.string().optional(),
    conditions: z.array(z.object({ type: z.string(), status: z.string() })).default([]),
  }),
});
const child = z.object({
  apiVersion: z.string(),
  kind: z.string(),
  metadata: meta,
  spec: z.object({ serviceAccountName: dns.optional() }),
  status: z.object({
    conditions: z.array(z.object({ type: z.string(), status: z.string() })).default([]),
    podName: dns.optional(),
    steps: z
      .array(
        z.object({
          container: label.optional(),
          terminated: z.object({ exitCode: z.number().int() }).optional(),
        }),
      )
      .max(64)
      .default([]),
    startTime: z.string().datetime().optional(),
    completionTime: z.string().datetime().optional(),
  }),
});
function verify(m: z.infer<typeof meta>, parent: z.infer<typeof meta>, kind: string) {
  const refs = m.ownerReferences.filter((o) => o.controller);
  requireThat(
    !m.deletionTimestamp &&
      m.namespace === parent.namespace &&
      refs.length === 1 &&
      refs[0].uid === parent.uid &&
      refs[0].name === parent.name &&
      refs[0].kind === kind &&
      refs[0].apiVersion === 'tekton.dev/v1',
  );
}
export async function tasksFor(c: Client, s: Stack, uid: string, gate?: import('./evidence').Gate) {
  permit(c.allowed('execution'));
  const x = s.status.execution,
    b = x?.integration,
    ns = b?.namespace;
  supported(
    ns &&
      c.scope.workflowNamespaces.includes(ns) &&
      b.engine === 'tekton' &&
      b.kind === 'PipelineRun' &&
      b.apiVersion === 'tekton.dev/v1' &&
      b.serviceAccountName,
  );
  requireThat(
    x?.sequence &&
      x.workflowUID === uid &&
      x.workflow &&
      x.intent?.uid === s.metadata.uid &&
      s.metadata.namespace === c.scope.namespace,
  );
  const path = (v: string) => '/apis/tekton.dev/' + v + '/namespaces/' + ns + '/';
  const pr = pipeline.parse(await c.call(path('v1') + 'pipelineruns/' + dns.parse(x.workflow)));
  if (gate) {
    const active = pr.status.conditions.filter((c) => c.type === 'Succeeded');
    requireThat(
      !pr.spec.status &&
        !pr.status.completionTime &&
        active.length === 1 &&
        active[0].status === 'Unknown',
    );
  }
  const m = pr.metadata,
    a = m.annotations;
  requireThat(
    m.uid === uid &&
      m.name === x.workflow &&
      m.namespace === ns &&
      !m.deletionTimestamp &&
      a['iacstack.io/uid'] === s.metadata.uid &&
      a['iacstack.io/namespace'] === s.metadata.namespace &&
      a['iacstack.io/stack'] === s.metadata.name &&
      pr.spec.taskRunTemplate.serviceAccountName === b.serviceAccountName,
  );
  requireThat(
    createHash('sha256')
      .update(canonical(pr.spec.pipelineSpec as InputValue))
      .digest('hex') === b.sha256,
  );
  const names = new Set<string>();
  for (const group of [pr.spec.pipelineSpec.tasks, pr.spec.pipelineSpec.finally]) {
    for (const t of z.array(z.object({ name: label })).parse(group ?? [])) {
      requireThat(!names.has(t.name));
      names.add(t.name);
    }
  }
  const items = [],
    seen = new Set<string>();
  for (const r of pr.status.childReferences) {
    const custom = r.kind === 'CustomRun',
      version = custom ? 'v1beta1' : 'v1';
    requireThat(r.apiVersion === 'tekton.dev/' + version && names.has(r.pipelineTaskName));
    const raw = await c.call(path(version) + (custom ? 'customruns/' : 'taskruns/') + r.name);
    const task = child.parse(raw);
    verify(task.metadata, m, 'PipelineRun');
    const t = task.metadata;
    requireThat(
      task.kind === r.kind &&
        task.apiVersion === r.apiVersion &&
        t.name === r.name &&
        (!r.uid || r.uid === t.uid) &&
        !seen.has(t.uid) &&
        t.labels['tekton.dev/pipelineTask'] === r.pipelineTaskName &&
        (custom || task.spec.serviceAccountName === b.serviceAccountName),
    );
    seen.add(t.uid);
    const st = task.status,
      conditions = st.conditions.filter((v) => v.type === 'Succeeded');
    requireThat(conditions.length <= 1);
    const value = conditions[0]?.status;
    if (gate) {
      requireThat(task.spec.serviceAccountName === b.serviceAccountName);
      z.object({
        status: z.object({ retriesStatus: z.array(z.unknown()).max(0).optional() }),
      }).parse(raw);
    }
    if (gate && t.uid === gate.nodeID) {
      const current = z
        .object({
          spec: z.object({
            customRef: z
              .object({
                apiVersion: z.literal('iacstack.io/v1alpha1'),
                kind: z.literal('IaCStackApprovalGate'),
              })
              .strict(),
            params: z.array(z.object({ name: z.string(), value: z.string() })),
            status: z.literal('').optional(),
            retries: z.literal(0).optional(),
            customSpec: z.never().optional(),
          }),
        })
        .parse(raw);
      const params = current.spec.params;
      requireThat(
        custom &&
          value === 'Unknown' &&
          !st.completionTime &&
          params.filter((p) => p.name === 'plan-id' && p.value === gate.planID).length === 1 &&
          (params.length === 1 ||
            (params.length === 2 &&
              params.some(
                (p) => p.name === 'iacstack-contract-role' && p.value === 'v1.approval',
              ))),
      );
    }
    if (gate && t.uid === gate.artifactNodeID) {
      const values = z
        .object({
          status: z.object({
            results: z.array(z.object({ name: z.string(), value: z.unknown() })),
          }),
        })
        .parse(raw).status.results;
      requireThat(
        !custom &&
          value === 'True' &&
          new Set(values.map((v) => v.name)).size === values.length &&
          values.some((v) => v.name === 'decision' && v.value === 'RequireApproval') &&
          values.some((v) => v.name === 'plan-id' && v.value === gate.planID),
      );
    }
    const split = !custom && st.steps.length > 1;
    const containers = new Set<string>();
    for (const step of split ? st.steps : [st.steps[0]]) {
      const container = step?.container;
      if (split) {
        requireThat(container?.startsWith('step-') && !containers.has(container));
        containers.add(container!);
      }
      const id = split
        ? 'step-' +
          createHash('sha256')
            .update(t.uid + '\n' + container)
            .digest('hex')
            .slice(0, 40)
        : t.uid;
      const phase = split
        ? step?.terminated
          ? step.terminated.exitCode === 0
            ? 'Succeeded'
            : 'Failed'
          : 'Unknown'
        : value === 'True'
          ? 'Succeeded'
          : value === 'False'
            ? 'Failed'
            : 'Unknown';
      items.push({
        id,
        name: split ? r.pipelineTaskName + '.' + container : r.pipelineTaskName,
        type: r.kind,
        phase,
        started: st.startTime,
        finished: st.completionTime,
        logs: !!(
          !custom &&
          st.podName &&
          container?.startsWith('step-') &&
          c.allowed('logs') &&
          c.scope.publishedLogs.includes(r.pipelineTaskName)
        ),
        meta: t,
        pod: st.podName,
        container,
      });
    }
  }
  requireThat(new Set(items.map((x) => x.id)).size === items.length);
  return items;
}
export async function taskLog(c: Client, s: Stack, uid: string, node: string) {
  permit(c.allowed('logs'));
  const t = (await tasksFor(c, s, uid)).find((v) => v.id === node);
  permit(t?.logs && t.pod && t.container);
  const path = '/api/v1/namespaces/' + t.meta.namespace + '/pods/' + t.pod;
  const read = async () => {
    const p = z
      .object({
        apiVersion: z.literal('v1'),
        kind: z.literal('Pod'),
        metadata: meta,
        spec: z.object({ containers: z.array(z.object({ name: label })) }),
      })
      .parse(await c.call(path));
    verify(p.metadata, t.meta, 'TaskRun');
    requireThat(
      p.metadata.name === t.pod &&
        p.spec.containers.filter((x) => x.name === t.container).length === 1,
    );
    return p.metadata.uid;
  };
  const before = await read();
  const result = await c.call(
    path + '/log?container=' + t.container + '&tailLines=160&limitBytes=49153',
    'GET',
    undefined,
    true,
  );
  requireThat((await read()) === before);
  const after = (await tasksFor(c, s, uid)).find((v) => v.id === node);
  requireThat(
    after?.logs &&
      after.meta.uid === t.meta.uid &&
      after.container === t.container &&
      after.pod === t.pod,
  );
  return result;
}

// Only host-published, sanitized review text. There is no Secret read path.
export async function publishedReview(c: Client, s: Stack, g: import('./evidence').Gate) {
  permit(c.allowed('review') && c.allowed('artifact') && c.scope.artifacts.includes(g.artifact));
  const x = s.status.execution;
  requireThat(
    g.artifact === 'plan' &&
      x?.approval === g &&
      x.workflowUID === g.workflowUID &&
      x.integration?.reviewDigest === true &&
      x.integration.controllerClaim === true &&
      boundReview(s) &&
      g.preview?.workflowUID === g.workflowUID,
  );
  const matches = c.scope.tektonReviews?.filter(
    (r) =>
      r.stackUID === s.metadata.uid && r.workflowUID === g.workflowUID && r.planID === g.planID,
  );
  supported(matches?.length === 1);
  const entries = await tasksFor(c, s, g.workflowUID, g);
  requireThat(
    entries.some((t) => t.meta.uid === g.artifactNodeID && t.type === 'TaskRun') &&
      entries.some((t) => t.meta.uid === g.nodeID && t.type === 'CustomRun'),
  );
  const text = matches[0].content;
  requireThat(
    Buffer.byteLength(text) === g.preview.size &&
      createHash('sha256').update(text).digest('hex') === g.preview.sha256 &&
      !Array.from(text).some((ch) => ch !== '\n' && ch !== '\t' && /\p{Cc}/u.test(ch)),
    409,
    'ReviewChanged',
  );
  return text;
}
