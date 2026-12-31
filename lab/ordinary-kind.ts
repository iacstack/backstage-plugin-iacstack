// Operator-side, read-only checkpoints on a pre-provisioned isolated CI executor.
// No dispatch, merge, kubectl apply, resume, approval or external SCM access.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, realpathSync, statSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { parse } from 'yaml';
import { z } from 'zod';
import {
  access,
  client,
  settings,
  nativeFamilies,
  authorized,
} from '../plugins/backend/src/access';
import { attribution, fingerprint } from '../plugins/backend/src/flow';
import {
  installation,
  ordinaryDiscovery,
  observeOrdinary,
  checkOrdinaryDeployment,
} from '../plugins/backend/src/ordinary090';
import { checkCapture, compareReturn } from './ordinary-return';
import { digest, label } from '../plugins/backend/src/contract';

const stage = z
  .enum(['preflight', 'plan', 'final', 'detached', 'revoked', 'snapshot', 'return'])
  .parse(process.argv[2]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const gitSHA = z.string().regex(/^[a-f0-9]{40}$/);
const order = z.strictObject({
  request: z.uuid(),
  stamp: digest,
  source: digest,
  installation: digest,
  task: z.string().min(1),
  path: z.string().regex(/^infra\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.yaml$/),
  digest,
  number: z.number().int().positive(),
  base: gitSHA,
  head: gitSHA,
  commit: gitSHA,
  gitReviewer: z.string().min(1),
  gitApprovedHead: gitSHA,
  reservations: z.literal(1),
  dispatches: z.literal(1),
  proposals: z.literal(1),
  deliveries: z.literal(1),
});
async function check() {
  const { CI, RUNNER_TEMP, REVIEWED_SHA } = process.env;
  assert(
    CI === 'true' &&
      process.platform === 'linux' &&
      process.arch === 'x64' &&
      RUNNER_TEMP &&
      REVIEWED_SHA,
  );
  const dir = realpathSync(RUNNER_TEMP) + '/ordinary-i6';
  assert(realpathSync(dir) === dir && (statSync(dir).mode & 0o077) === 0);
  const file = (name: string) => readFileSync(dir + '/' + name);
  const json = (name: string) => JSON.parse(file(name + '.json').toString());
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, {
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        KUBECONFIG: dir + '/kubeconfig',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_ALLOW_PROTOCOL: 'file',
        GIT_NO_REPLACE_OBJECTS: '1',
        GIT_TERMINAL_PROMPT: '0',
      },
    });
  const text = (cmd: string, ...args: string[]) =>
    run(cmd, ...args)
      .toString()
      .trim();
  assert(text('git', 'rev-parse', 'HEAD') === gitSHA.parse(REVIEWED_SHA));
  assert(text('git', 'status', '--porcelain') === '');
  const env = z
    .strictObject({
      kind: z.string().regex(/^ordinary-i6-[a-z0-9-]+$/),
      actor: z.string(),
      name: label,
      tenant: label,
      catalog: label,
      destination: label,
      groups: z.array(z.string()),
      scope: z.unknown(),
      expires: z.iso.datetime(),
      isolated: z.literal(true),
      noEgress: z.literal(true),
      operatorVerified: z.literal(true),
    })
    .parse(json('environment'));
  assert(Date.parse(env.expires) > Date.now());
  const [s] = settings.parse([env.scope]),
    p = s.ordinaryStackLab;
  assert(p);
  const key = installation(s, env.tenant, env.catalog, env.destination);
  const capture = () => ({
    detail: json('readback'),
    progress: json('progress'),
    timeline: json('timeline'),
  });
  const original = () => {
    const o = order.parse(json('order'));
    assert(o.installation === key && o.gitReviewer !== env.actor && o.gitApprovedHead === o.head);
    return o;
  };
  const reader = async () => {
    const [who] = access([s], env.actor, new Set(['observeIntent']), new Set(env.groups));
    return client(who);
  };
  // Independent diagnostic only. Never enter the checkpoint chain or touch Argo.
  if (stage === 'snapshot' || stage === 'return') {
    const o = original();
    return compareReturn(
      await reader(),
      { ...o, name: env.name, destination: env.destination },
      json('fact'),
      capture(),
      stage === 'return' ? json('receipt') : undefined,
    );
  }
  const kube = parse(file('kubeconfig').toString());
  assert(
    kube['current-context'] === 'kind-' + env.kind &&
      kube.clusters.length === 1 &&
      kube.contexts.length === 1 &&
      kube.users.length === 1,
  );
  const cluster = kube.clusters[0].cluster;
  assert(
    cluster.server === s.api &&
      !cluster['insecure-skip-tls-verify'] &&
      !cluster['proxy-url'] &&
      !kube.users[0].user.exec &&
      !kube.users[0].user['auth-provider'],
  );
  assert(sha(Buffer.from(cluster['certificate-authority-data'], 'base64')) === p.caSHA256);
  const get = (resource: string, ns?: string) =>
    JSON.parse(
      text(
        'kubectl',
        '--request-timeout=10s',
        'get',
        resource,
        ...(ns ? ['-n', ns] : []),
        '-o',
        'json',
      ),
    );
  assert(get('namespace/kube-system').metadata.uid === p.clusterUID);
  const nodes = get('nodes').items;
  assert(nodes.length === 1 && nodes[0].metadata.name === env.kind + '-control-plane');
  for (const [name, kind] of Object.entries(nativeFamilies)) {
    const crd = get('crd/' + name + '.iacstack.io');
    assert(
      crd.spec.names.kind === kind &&
        crd.spec.scope === 'Namespaced' &&
        equal(crd.status.storedVersions, ['v1alpha1']),
    );
    assert(
      equal(
        crd.spec.versions
          .filter((v: { served: boolean }) => v.served)
          .map((v: { name: string; storage: boolean }) => [v.name, v.storage])
          .sort(),
        [
          ['v1alpha1', true],
          ['v1beta1', false],
        ],
      ),
    );
  }
  for (const k of ['reader', 'chart', 'rendered', 'cli', 'module', 'inventory'] as const)
    assert(sha(file(k)) === p.artifacts[k]);
  assert(
    text('git', '-C', dir + '/controller', 'rev-parse', 'HEAD') === p.revision &&
      text('git', '-C', dir + '/controller', 'rev-parse', 'HEAD^{tree}') === p.tree &&
      text('git', '-C', dir + '/controller', 'status', '--porcelain') === '',
  );
  const inv = z
    .object({
      controllerImageID: z.string().min(1),
      workflowTemplate: digest,
      integrationHash: digest,
      applicationPolicy: z.literal('RequireApproval'),
      rolesVerified: z.literal(true),
      giteaIsolated: z.literal(true),
      scaffolderVerified: z.literal(true),
      runnerVerified: z.literal(true),
      controllerManifest: digest,
      argoManifest: digest,
      runnerManifest: digest,
    })
    .parse(JSON.parse(file('inventory').toString()));
  for (const k of ['controllerManifest', 'argoManifest', 'runnerManifest'] as const)
    assert(inv[k] === p.artifacts[k]);
  assert(inv.integrationHash === p.integrationHash);
  const d = s.deployment;
  const dep = get('deployment/' + d.name, d.namespace);
  const owned = (
    r: { metadata: { ownerReferences?: { uid: string; controller: boolean }[] } },
    uid: string,
  ) => r.metadata.ownerReferences?.some((o) => o.controller && o.uid === uid);
  const rs = get('replicasets', d.namespace).items.filter((r: typeof dep) =>
    owned(r, p.deploymentUID),
  );
  const pods = get('pods', d.namespace).items.filter((pod: typeof dep) =>
    rs.some((r: typeof dep) => owned(pod, r.metadata.uid)),
  );
  assert(
    pods.length === dep.spec.replicas &&
      pods.every(
        (pod: typeof dep) =>
          !pod.metadata.deletionTimestamp &&
          pod.status.phase === 'Running' &&
          pod.spec.containers.length === 1 &&
          pod.spec.containers[0].image === d.image &&
          pod.status.containerStatuses[0].ready &&
          pod.status.containerStatuses[0].imageID === inv.controllerImageID,
      ),
  );
  const i = p.integration;
  const volumes = dep.spec.template.spec.volumes.filter(
    (v: { name: string }) => v.name === 'controller-config',
  );
  assert(volumes.length === 1);
  const config = get('configmap/' + label.parse(volumes[0].configMap.name), d.namespace);
  assert(config.immutable && !config.metadata.deletionTimestamp);
  const cfg = parse(config.data['controller-config.yaml']);
  assert(
    cfg.platform.configRevision === p.configRevision &&
      cfg.platform.namespace === d.namespace &&
      cfg.platform.outputContracts.enabled &&
      cfg.platform.composition.enabled === false,
  );
  const alias = cfg.workflows.filter((w: { name: string }) => w.name === 'governed');
  assert(alias.length === 1);
  const w = alias[0],
    oMap = w.parameters.output;
  assert(
    w.contract.authorization === true &&
      w.contract.controllerClaim === true &&
      w.contract.reviewDigest === true,
  );
  assert(
    equal(i, {
      namespace: w.namespace,
      templateRef: w.templateRef.name,
      serviceAccountName: w.serviceAccountName,
      intent: w.parameters.input.intent,
      state: oMap.executionProgress,
      authorization: oMap.authorizationRequest,
      result: oMap.executionResult,
      resolvedSource: oMap.executionBinding,
      approvalRequest: oMap.approvalRequest,
      reviewDigest: true,
      controllerClaim: true,
    }),
  );
  const wf = get('workflowtemplate.argoproj.io/' + i.templateRef, i.namespace);
  assert(
    !wf.metadata.deletionTimestamp &&
      wf.spec.serviceAccountName === i.serviceAccountName &&
      fingerprint(wf.spec) === inv.workflowTemplate,
  );
  const runner = wf.spec.templates.filter((v: { name: string }) => v.name === 'apply');
  assert(
    runner.length === 1 &&
      (runner[0].container ?? runner[0].script)?.image?.endsWith(
        '@sha256:' + p.artifacts.runnerManifest,
      ),
  );
  const argo = get('deployments', i.namespace).items;
  assert(
    argo.some(
      (v: typeof dep) =>
        v.status.readyReplicas > 0 &&
        v.spec.template.spec.containers.some((c: { image: string }) =>
          c.image.endsWith('@sha256:' + p.artifacts.argoManifest),
        ),
    ),
  );
  const c = await reader();
  await checkOrdinaryDeployment(c, p);
  await ordinaryDiscovery(c, p);
  const permitted = await authorized(c, 'get', 'iacstacks', env.name);
  assert(permitted === (stage !== 'revoked'));
  const save = (v: object) =>
    writeFileSync(dir + '/' + stage + '.checked', JSON.stringify(v), { flag: 'wx', mode: 0o600 });
  const prior = (k: string) => JSON.parse(file(k + '.checked').toString());
  const core = { revision: REVIEWED_SHA, installation: key, name: env.name };
  const stacks = get('iacstacks.iacstack.io', s.namespace).items;
  if (stage === 'preflight') {
    assert(
      !stacks.length &&
        !get('iacstackclaims.iacstack.io', s.namespace).items.length &&
        !get('workflows.argoproj.io', i.namespace).items.length,
    );
    save(core);
    return;
  }
  assert(equal(prior('preflight'), core));
  const o = original();
  const git = (...args: string[]) => run('git', '--git-dir=' + dir + '/mirror.git', ...args);
  assert(
    git('rev-list', '--parents', '-n', '1', o.commit).toString().trim() ===
      [o.commit, o.base, o.head].join(' '),
  );
  for (const rev of [o.head, o.commit]) {
    assert(
      git('diff', '--no-ext-diff', '--name-only', '-z', o.base, rev, '--').toString() ===
        o.path + '\0',
    );
    assert(sha(git('cat-file', 'blob', rev + ':' + o.path)) === o.digest);
  }
  const doc = parse(git('cat-file', 'blob', o.commit + ':' + o.path).toString());
  assert(
    stacks.length === 1 &&
      doc.kind === 'IaCStack' &&
      doc.metadata.name === env.name &&
      doc.metadata.namespace === s.namespace &&
      doc.spec.workflowRef.name === 'governed',
  );
  const obj = stacks[0],
    x = obj.status.execution;
  assert(
    obj.metadata.annotations['iacstack.io/revision'] === o.commit &&
      obj.metadata.generation === 1 &&
      equal(
        { ...doc.spec, suspend: false, lifecycle: { ...doc.spec.lifecycle, destroy: false } },
        obj.spec,
      ),
  );
  const identity = {
    ...core,
    order: fingerprint(o),
    stack: obj.metadata.uid,
    workflow: x.workflowUID,
    sequence: x.sequence,
    plan: fingerprint([x.approval.nodeID, x.approval.planID, x.approval.preview.sha256]),
  };
  if (stage !== 'plan') assert(equal(prior('plan'), identity));
  if (stage === 'detached') assert(equal(prior('final'), identity));
  if (stage === 'revoked') assert(equal(prior('detached'), identity));
  const native = get('workflows.argoproj.io', i.namespace).items;
  assert(
    native.length === 1 &&
      native[0].metadata.uid === x.workflowUID &&
      native[0].metadata.name === x.workflow &&
      native[0].metadata.labels['iacstack.io/stack-uid'] === obj.metadata.uid,
  );
  const data = capture(),
    portal = data.detail;
  checkCapture(
    data,
    { request: o.request, name: env.name },
    stage === 'revoked' || stage === 'plan' ? stage : 'observed',
  );
  const item = portal.items[0];
  if (stage === 'revoked') {
    save(identity);
    return;
  }
  const fact = attribution.parse(json('fact'));
  assert(
    fact.request === o.request &&
      fact.stamp === o.stamp &&
      fact.task === o.task &&
      fact.destination === env.destination &&
      fact.admissions.length === 1,
  );
  const claim = fact.admissions[0],
    link = claim.ordinary;
  assert(
    link &&
      link.path === o.path &&
      link.revision === o.commit &&
      link.source === o.source &&
      claim.digest === o.digest &&
      claim.uid === identity.stack &&
      claim.name === env.name,
  );
  const view = await observeOrdinary(c, claim, key);
  assert(
    view.state === item.state &&
      item.approval === view.approval &&
      item.correlated &&
      item.attempt === x.sequence &&
      Math.abs(Date.now() - Date.parse(item.observedAt)) < 30000,
  );
  const effects = json('effects');
  if (stage === 'plan') {
    assert(
      view.approval === 'Pending' &&
        !obj.status.claim &&
        !get('iacstackclaims.iacstack.io', s.namespace).items.length &&
        !effects.length &&
        native[0].status.phase !== 'Pending',
    );
    assert(
      link.integrated?.number === o.number &&
        link.integrated.base === o.base &&
        link.integrated.head === o.head &&
        link.integrated.commit === o.commit,
    );
  } else {
    if (stage === 'detached')
      assert(!fact.review && !claim.sync && !link.integrated && !portal.git && !item.sync);
    const audit = json('decision-audit');
    assert(
      audit.human === true &&
        audit.actor &&
        audit.actor !== env.actor &&
        audit.uid === x.acceptedApproval.recordUID &&
        audit.plan === identity.plan &&
        audit.request === o.request,
    );
    const approvals = get('iacstackapprovals.iacstack.io', s.namespace).items;
    assert(
      approvals.length === 1 &&
        approvals[0].metadata.uid === audit.uid &&
        approvals[0].spec.decision === 'Approve' &&
        approvals[0].spec.stackUID === identity.stack,
    );
    assert(
      view.state === 'Verified' &&
        view.approval === 'Approved' &&
        native[0].status.phase === 'Succeeded',
    );
    const apply = Object.values(native[0].status.nodes).filter(
      (v: unknown) =>
        z
          .object({
            type: z.literal('Pod'),
            templateName: z.literal('apply'),
            phase: z.literal('Succeeded'),
          })
          .safeParse(v).success,
    );
    assert(
      apply.length === 1 &&
        effects.length === 1 &&
        effects[0].workflowUID === identity.workflow &&
        effects[0].claimUID === obj.status.claim.uid &&
        Date.parse(effects[0].at) >= Date.parse(obj.status.claim.acceptedAt) &&
        effects[0].verified === true,
    );
  }
  save(identity);
}
check()
  .then((result) =>
    result
      ? console.log('Read-only comparison matched:', result, '(no checkpoint or D5-13 verdict)')
      : console.log('PASS isolated checkpoint', stage),
  )
  .catch(() => {
    console.error('BLOCKED', stage, 'Preserve the same request. Check protected evidence.');
    process.exitCode = 1;
  });
