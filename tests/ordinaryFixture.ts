// Synthetic wire objects for isolated reader tests. No image or installation is attested here.
import { randomUUID } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parse, stringify } from 'yaml';
import knex from 'knex';
import { ConfigReader } from '@backstage/config';
import { Local } from './localSqlite';
import { nativeFamilies, prefix, type Client } from '../plugins/backend/src/access';
import { fingerprint, flowRecord, type FlowClient, attribution } from '../plugins/backend/src/flow';
import { confirm, registerRequest, requestDetail } from '../plugins/backend/src/requests';
import { journalSettings, openStore } from '../plugins/backend/src/requestStore';
import { readSettings, session } from '../plugins/backend/src/libraries';
import { sha256, pathFor } from '../plugins/backend/src/offering';
import { preloaded } from '../plugins/backend/src/preloaded';
import { hash } from '../plugins/backend/src/contract';
import { labRevision, pins091 } from '../plugins/backend/src/ordinaryProfile';

export const date = (seconds = 0) => new Date(Date.now() + 1000 * seconds).toISOString();
export const actor = 'user:default/ana';
export async function ordinaryOrder(
  cleanup: (fn: () => Promise<void>) => void,
  endpoint?: { api: string; caFile: string; tokenFile: string },
  shared = false,
  local?: { capabilitiesUID: string; configRevision: string; moduleRevision: string },
  modern = false,
) {
  const dir = mkdtempSync(tmpdir() + '/ordinary-');
  const db = knex({
    client: Local,
    connection: { filename: dir + '/journal' },
    useNullAsDefault: true,
  });
  cleanup(async () => {
    await db.destroy();
    rmSync(dir, { recursive: true, force: true });
  });
  const example = parse(readFileSync('examples/authorized-flow.yaml', 'utf8'));
  const d = example.destinations[2];
  const entity = {
    kind: 'Template',
    apiVersion: 'scaffolder.backstage.io/v1beta3',
    metadata: { name: 'open-infra-review-v3', namespace: 'default' },
    spec: {
      steps: [{ id: 'propose', name: 'Propose', action: 'test:propose' }],
      output: { pullRequest: 'fixture' },
    },
  };
  const policy = example.flowPolicies[0];
  policy.expires = date(900);
  policy.templateDigest = d.publishing.templateDigest = 'sha256:' + fingerprint(entity.spec);
  const store = await openStore(
    { getClient: async () => db, migrations: { skip: false } },
    journalSettings.parse({
      tenant: 'lab',
      writesEnabled: true,
      replayDays: 90,
      flowPolicies: [policy],
    }),
  );
  const revision = local?.moduleRevision ?? 'a'.repeat(40);
  const source = {
    repository: 'https://github.com/example/modules',
    path: 'modules/mail',
    revision,
    workflow: 'governed',
  };
  const def = {
    apiVersion: 'portal.iacstack.io/v1alpha2',
    kind: 'Offering',
    id: 'mail',
    title: 'Mail',
    version: 'v1',
    source,
    schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  };
  const ref = {
    kind: 'Offering' as const,
    id: def.id,
    version: def.version,
    digest: sha256(stringify(def)),
  };
  const content = JSON.stringify({
    version: 'catalog/v1',
    revision,
    files: { [pathFor(ref)]: stringify(def) },
  });
  const file = dir + '/catalog.json';
  writeFileSync(file, content);
  const data = parse(readFileSync('examples/central-catalog.yaml', 'utf8'));
  const catalog = data.iacstack.catalogs[0];
  catalog.registry = {
    bindings: [source],
    entries: [{ ...ref, title: def.title, commit: revision }],
  };
  catalog.preloaded = { file, digest: sha256(content), expires: date(900), reviewed: true };
  catalog.destinations = [d];
  catalog.grants = [
    {
      subject: actor,
      id: 'own',
      mode: 'consume',
      history: { own: true, group: false },
      destinations: [d.id],
    },
  ];
  const team = 'group:default/payments';
  if (shared)
    catalog.grants = [team, 'group:default/orders'].map((subject, j) => ({
      subject,
      id: 'g' + j,
      mode: 'consume',
      destinations: [d.id],
      history: { own: true, group: true, groupUid: 'uid' + j },
    }));
  const fake = hash(['test only']);
  const profile = {
    profile: 'kind-i6',
    tenant: 'lab',
    catalog: 'platform',
    destination: d.id,
    policyRevision: fake,
    clusterUID: randomUUID(),
    caSHA256: endpoint ? sha256(readFileSync(endpoint.caFile, 'utf8')) : fake,
    issued: date(-10),
    expires: date(900),
    hostVerified: true,
    revision: labRevision,
    tree: '546cbe4a88e8099bb2b0092a7600da9b7323060c',
    vectors: '0b2f1cc2dc20146f25961499741d5a0c07278b7947a6103a4edf2f68d47e6494',
    crds: 'ac79fbccb6998557f2853d9bc0609ccd72b874d35e629709faae4f673e49bc83',
    ...(modern ? { ...pins091, profile: 'kind-091' } : {}),
    storedVersions: ['v1alpha1'],
    artifacts: {
      platform: 'linux/amd64',
      inventory: fake,
      reader: fake,
      chart: fake,
      rendered: fake,
      controllerManifest: fake,
      argoManifest: fake,
      runnerManifest: fake,
      cli: fake,
      module: fake,
      moduleRevision: revision,
    },
    deploymentUID: randomUUID(),
    deploymentGeneration: 2,
    capabilitiesUID: local?.capabilitiesUID ?? randomUUID(),
    configRevision: local?.configRevision ?? 'fixture',
    integrationHash: fake,
    integration: {
      namespace: 'argo',
      templateRef: 'terraform-manual',
      serviceAccountName: 'iacstack-runner',
      intent: 'intent',
      state: 'execution-progress',
      authorization: 'authorization-request',
      result: 'execution-result',
      resolvedSource: 'execution-binding',
      approvalRequest: 'approval-request',
      controllerClaim: true,
      reviewDigest: true,
    },
  };
  // The I6 Argo adapter has no check profile. Go sorts maps but marshals
  // CheckProfile in declaration order (image, account, UID).
  if (local)
    profile.integrationHash = fingerprint([
      profile.integration,
      { image: '', serviceAccountName: '', serviceAccountUID: '' },
    ]);
  const image = 'example.invalid/controller@sha256:' + fake;
  data.iacstack.scopes = [
    {
      cluster: d.cluster,
      namespace: d.namespace,
      environment: 'lab',
      team: 'test',
      entities: [],
      sharedNamespace: true,
      api: endpoint?.api ?? 'https://127.0.0.1:9443',
      caFile: endpoint?.caFile ?? 'unused',
      deployment: {
        version: modern ? 'v0.9.1' : 'v0.9.0',
        name: 'controller',
        namespace: 'platform',
        image,
      },
      ordinaryStackLab: profile,
      grants: [
        {
          user: actor,
          identity: 'portal:ana',
          tokenFile: endpoint?.tokenFile ?? 'unused',
          provenance: true,
          actions: ['observeIntent'],
        },
      ],
    },
  ];
  if (shared)
    data.iacstack.scopes[0].grants.push({
      ...data.iacstack.scopes[0].grants[0],
      user: 'user:default/bob',
      identity: 'portal:bob',
    });
  const config = readSettings(new ConfigReader(data));
  const login = (user = actor, observe = true, groups = shared ? [team] : []) =>
    session(
      config,
      user,
      new Set(
        observe
          ? ['consume', 'requests.readOwn', 'observeIntent', 'requests.readGroup']
          : ['consume', 'requests.readOwn'],
      ),
      new Set(groups),
    );
  const p = login();
  const repo: typeof preloaded = async (scope) => {
    if (!scope.preloaded) throw Error('no destination access');
    return preloaded(scope);
  };
  const task = {
    id: 'task-one',
    status: 'completed',
    spec: {
      apiVersion: entity.apiVersion,
      ...entity.spec,
      parameters: {},
      user: { ref: actor },
      templateInfo: { entityRef: d.publishing.templateRef },
    },
  };
  let sends = 0;
  const client: FlowClient = {
    entity: async () => entity,
    dispatch: async (input) => {
      sends++;
      task.spec.parameters = input.values;
      return { id: task.id };
    },
    read: async (_, events) =>
      events
        ? [
            {
              taskId: task.id,
              type: 'completion',
              body: {
                output: {
                  pullRequest: {
                    created: true,
                    number: 42,
                    url: 'https://git.intra.example/platform/infra/pulls/42',
                  },
                },
              },
            },
          ]
        : task,
  };
  const raw = { mode: 'consume', catalog: catalog.id, service: 'mail', ref, values: {} };
  const preview = await confirm(store, p, raw, repo, client);
  const { confirmation: id, stamp } = preview;
  const submit = () =>
    registerRequest(
      store,
      p,
      repo,
      { confirmation: id, stamp, payload: JSON.stringify(raw) },
      { client, refresh: async () => p },
    );
  await submit();
  const { row, nodes } = await store.lookup(p, id);
  const flow = flowRecord.parse(JSON.parse(row.flow!));
  const { name, digest } = nodes[0],
    { path, content: yaml } = preview.files[0];
  const manifest = parse(yaml);
  const { namespace, cluster } = d;
  const caps = {
    schema: 'iacstack.io/capabilities/v1',
    controllerVersion: modern ? 'v0.9.1' : 'v0.9.0',
    configRevision: 'fixture',
    outputContracts: 'v2',
    composition: 'disabled',
    catalog: 'disabled',
    readyUntil: date(120),
    history: 'disabled',
  };
  const cm = {
    apiVersion: 'v1',
    kind: 'ConfigMap',
    metadata: {
      name: 'iacstack-capabilities',
      namespace: 'platform',
      uid: profile.capabilitiesUID,
    },
  };
  const dep = {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      name: 'controller',
      namespace: 'platform',
      uid: profile.deploymentUID,
      generation: 2,
    },
    spec: { replicas: 1, template: { spec: { containers: [{ name: 'controller', image }] } } },
    status: {
      observedGeneration: 2,
      replicas: 1,
      readyReplicas: 1,
      updatedReplicas: 1,
      availableReplicas: 1,
    },
  };
  const discovery = () =>
    Object.entries(nativeFamilies).map(([name, kind]) => ({
      name,
      kind,
      namespaced: true,
      verbs: ['get'],
    }));
  const versions = [discovery(), discovery()];
  const calls: string[] = [];
  const auth = { deny: '', who: 'portal:ana' };
  const base = prefix(namespace);
  const c: Client = {
    ...p.access[0],
    base,
    argo: undefined,
    call: async (path, verb = 'GET', body) => {
      calls.push(verb + ' ' + path);
      if (verb === 'POST' && path === '/apis/authentication.k8s.io/v1/selfsubjectreviews')
        return { status: { userInfo: { username: auth.who } } };
      if (verb === 'POST' && path === '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews') {
        const a = (body as { spec: { resourceAttributes: Record<string, string> } }).spec
          .resourceAttributes;
        const valid = [
          ['apps', 'platform', 'deployments', 'controller'],
          ['', 'platform', 'configmaps', 'iacstack-capabilities'],
          ['iacstack.io', namespace, 'iacstacks', name],
        ];
        return {
          status: {
            allowed:
              a.verb === 'get' &&
              valid.some(
                (t) => t.join('/') === [a.group, a.namespace, a.resource, a.name].join('/'),
              ) &&
              auth.deny !== a.resource,
          },
        };
      }
      if (verb !== 'GET') throw Error('unexpected write');
      if (path === '/apis/apps/v1/namespaces/platform/deployments/controller') return dep;
      if (path === '/api/v1/namespaces/platform/configmaps/iacstack-capabilities')
        return { ...cm, data: { 'capabilities.json': JSON.stringify(caps) } };
      if (path === '/apis/iacstack.io/v1alpha1' || path === '/apis/iacstack.io/v1beta1')
        return {
          groupVersion: path.slice(6),
          resources: versions[path.endsWith('alpha1') ? 0 : 1],
        };

      throw Error('unexpected request');
    },
  };
  return {
    store,
    p,
    config,
    profile,
    flow,
    row,
    stamp,
    id,
    name,
    digest,
    path,
    yaml,
    manifest,
    task,
    namespace,
    cluster,
    d,
    login,
    client,
    repo,
    submit,
    revision,
    fake,
    c,
    cm,
    caps,
    dep,
    calls,
    auth,
    versions,
    sends: () => sends,
  };
}
export async function ordinaryFixture(
  cleanup: (fn: () => Promise<void>) => void,
  endpoint?: { api: string; caFile: string; tokenFile: string },
  shared = false,
  modern = false,
) {
  const {
    store,
    p,
    config,
    profile,
    flow,
    row,
    stamp,
    id,
    name,
    digest,
    path,
    manifest,
    task,
    namespace,
    cluster,
    d,
    login,
    client,
    repo,
    submit,
    revision,
    fake,
    c,
    cm,
    caps,
    dep,
    calls,
    auth,
    versions,
    sends,
  } = await ordinaryOrder(cleanup, endpoint, shared, undefined, modern);
  const uid = randomUUID(),
    workflowUID = randomUUID(),
    commit = 'b'.repeat(40),
    sequence = 1,
    planID = hash('plan'),
    nodeID = 'review',
    previewDigest = hash('preview');
  const spec = manifest.spec;
  const intent = {
    stack: name,
    namespace,
    uid,
    generation: 1,
    revisionAnnotation: commit,
    operation: 'apply',
    deleting: false,
    inputs: spec.inputs,
    workflowRef: spec.workflowRef,
    sourceRef: spec.sourceRef,
  };
  const intentHash = modern ? fingerprint(intent) : hash('intent'),
    workflow = modern
      ? name.replaceAll('.', '-').slice(0, 44).replace(/-+$/, '') +
        '-' +
        intentHash.slice(0, 16) +
        '-1'
      : 'mail-fixture-1';
  const attempt = { workflowUID, workflow, sequence, intentHash, intent: fingerprint(intent) };
  const claim = {
    name,
    digest,
    cluster,
    namespace,
    kind: 'IaCStack',
    uid,
    generation: 1,
    admittedSpec: fingerprint(spec),
    ordinary: {
      installation: flow.observation,
      source: row.source,
      path,
      revision: commit,
      attempt,
    },
  };
  const fact = attribution.parse({
    request: id,
    destination: d.id,
    stamp,
    task: task.id,
    admissions: [claim],
  });
  store.config.observations = [fact];
  const recordName = 'approval-' + hash([uid, workflowUID, nodeID, planID]);
  const resolvedSource = { reference: revision, binding: 'binding' };
  const expiresAt = date(120);
  const approval = {
    preview: { workflowUID, sha256: previewDigest, size: 10, mediaType: 'text/plain' },
    workflow,
    workflowUID,
    intentHash,
    nodeID,
    planID,
    recordName,
    artifact: 'plan',
    artifactNodeID: 'plan-node',
    expiresAt,
    pending: false,
  };
  const execution = {
    workflowRef: 'governed',
    workflowUID,
    workflow,
    sequence,
    intentHash,
    intent,
    attempt: 0,
    trigger: 'GitOps',
    integration: structuredClone(profile.integration),
    resolvedSource,
    closure: 'Confirmed',
    finishedAt: date(-1),
    result: 'Ready',
    reason: 'Verified',
    phase: 'Succeeded',
    approvalExpected: true,
    approval,
    approvalState: 'Delivered',
    approvalDeliveredAt: date(-8),
    reviewBinding: {
      version: 'v1',
      state: 'Invalid',
      reason: 'Closed',
      stackUID: uid,
      observedGeneration: 1,
      workflowUID,
      nodeID,
      planID,
      sequence,
      expiresAt,
    },
    acceptedApproval: {
      recordUID: randomUUID(),
      recordName,
      workflowUID,
      nodeID,
      planID,
      decision: 'Approve',
      reviewDigest: previewDigest,
    },
    authorization: planID,
    grant: { id: fake, token: planID, expiresAt, policy: '' },
  };
  const status = {
    observedGeneration: 1,
    conditions: [{ type: 'Ready', status: 'True', reason: 'Verified', observedGeneration: 1 }],
    capabilities: {
      version: 'v1',
      alias: 'governed',
      engine: 'argo',
      generation: 1,
      intentHash,
      integrationHash: fake,
      claimProtocol: 'ControllerClaimV1',
      managedApproval: true,
      retry: true,
      check: false,
      reviewDigest: true,
    },
    execution,
    resolvedSource,
    claim: {
      workflow,
      workflowUID,
      intentHash,
      authorization: planID,
      grantID: fake,
      uid: randomUUID(),
      acceptedAt: date(-4),
    },
    outputs: { private: 'NEVER_DISCLOSE' },
  };
  const stack = {
    ...manifest,
    metadata: {
      ...manifest.metadata,
      generation: 1,
      uid,
      resourceVersion: '11',
      annotations: { 'iacstack.io/revision': commit },
    },
    status,
  };

  const call = c.call;
  c.call = async (path, verb = 'GET', body) => {
    if (verb === 'GET' && path === c.base + 'iacstacks/' + name) {
      calls.push(verb + ' ' + path);
      return stack;
    }
    return call(path, verb, body);
  };
  const read = (child?: string, principal = p) =>
    requestDetail(
      store,
      principal,
      id,
      repo,
      async (access) => ({ ...c, ...access }),
      child,
      undefined,
      client,
    );
  return {
    c,
    auth,
    read,
    login,
    store,
    config,
    p,
    repo,
    submit,
    client,
    id,
    stack,
    status,
    fact,
    caps,
    cm,
    versions,
    dep,
    calls,
    profile: config.scopes[0].ordinaryStackLab!,
    sends,
  };
}
