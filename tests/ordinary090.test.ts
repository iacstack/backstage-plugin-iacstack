import { test, type TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { ordinaryFixture, date, actor } from './ordinaryFixture';
import { fingerprint } from '../plugins/backend/src/flow';
import { runtime, settings, isNative } from '../plugins/backend/src/access';
import { stackReader } from '../plugins/backend/src/contract';
import { controllerCapability } from '../plugins/backend/src/versions';
import { nativeRuntime } from '../plugins/backend/src/libraries';

const load = (t: TestContext) => ordinaryFixture((fn) => t.after(fn));
type Lab = Awaited<ReturnType<typeof load>>;
async function hidden(f: Lab, label: string) {
  const d = await f.read();
  assert.equal(d.proposal?.source, 'flow', label);
  assert.equal(d.items[0].state, 'unknown', label);
  assert.equal(d.observedAt, undefined, label);
  assert(!('correlated' in d.items[0]), label);
  assert(!('approval' in d.items[0]), label);
}
async function changes(f: Lab, target: object, entries: Record<string, unknown>) {
  for (const [key, value] of Object.entries(entries)) {
    const previous = Reflect.get(target, key);
    Reflect.set(target, key, value);
    await hidden(f, key);
    if (previous === undefined) Reflect.deleteProperty(target, key);
    else Reflect.set(target, key, previous);
  }
}
test('D5-05/15 isolated scope, immutable installation, no change to the native selector', async (t) => {
  const f = await load(t),
    s = f.c.scope;
  const v = s.deployment.version;
  assert.equal(await runtime(f.c), undefined);
  assert.equal(isNative(v), false);
  assert(!nativeRuntime.shape.version.safeParse(v).success);
  assert(!stackReader(v).safeParse(f.stack).success);
  assert.equal(controllerCapability(v, 'ordinaryStacks').status, 'incompatible');
  assert.equal(f.calls.length, 0);
  for (const delta of [
    { sharedNamespace: undefined },
    { api: 'https://remote.invalid' },
    { caFile: undefined },
    { deployment: { ...s.deployment, image: 'invalid:v0.9.0' } },
    { grants: [{ ...s.grants[0], actions: ['observeIntent', 'decide'] }] },
    { grants: [{ ...s.grants[0], provenance: false }] },
  ])
    assert(!settings.safeParse([{ ...s, ...delta }]).success);
  for (const key of Object.keys(f.profile.artifacts)) {
    const copy = structuredClone(s);
    Reflect.deleteProperty(copy.ordinaryStackLab!.artifacts, key);
    assert(!settings.safeParse([copy]).success, key);
  }
  assert(
    !settings.safeParse([{ ...s, ordinaryStackLab: { ...f.profile, storedVersions: ['v1beta1'] } }])
      .success,
  );
  await changes(f, f.profile, {
    expires: date(-1),
    issued: date(15),
    clusterUID: randomUUID(),
    tenant: 'other',
    policyRevision: 'd'.repeat(64),
    caSHA256: 'e'.repeat(64),
  });
  await changes(f, f.profile.artifacts, {
    reader: 'd'.repeat(64),
    controllerManifest: 'a'.repeat(64),
  });
  await changes(f, f.dep.metadata, { uid: randomUUID(), generation: 6, deletionTimestamp: date() });
  await changes(f, f.dep.status, {
    replicas: 2,
    readyReplicas: 0,
    observedGeneration: 1,
    updatedReplicas: 0,
    availableReplicas: 0,
    unavailableReplicas: 1,
  });
  await changes(f, f.dep.spec.template.spec, { containers: [] });
  await changes(f, f.dep.spec.template.spec.containers[0], {
    name: 'other',
    image: 'invalid:v0.9.0',
  });
  delete s.ordinaryStackLab;
  await hidden(f, 'disabled');
});
test('D5-06 discovery independently checks both representations, every family, lease and UID', async (t) => {
  const f = await load(t);
  for (const list of f.versions) {
    for (const r of list) {
      await changes(f, r, { kind: 'Other', namespaced: false, name: 'unknown' });
      if (r.name === 'iacstacks') await changes(f, r, { verbs: ['list'] });
    }
    list.push(list[0]);
    await hidden(f, 'duplicate');
    list.pop();
  }
  await changes(f, f.caps, {
    controllerVersion: 'v0.9.1',
    schema: 'v2',
    configRevision: 'old',
    history: 'enabled',
    readyUntil: date(-1),
    catalog: 'v1',
    composition: 'v1alpha1',
    outputContracts: 'disabled',
  });
  await changes(f, f.caps, { readyUntil: date(200) });
  await changes(f, f.cm.metadata, { uid: randomUUID(), deletionTimestamp: date() });
  assert(!f.calls.some((c) => c.includes('/iacstacks/')));
});
test('D5-07 named reviews, tenant, identity, changed authority, no disclosure or replay', async (t) => {
  const f = await load(t);
  for (const resource of ['deployments', 'configmaps', 'iacstacks']) {
    f.auth.deny = resource;
    await hidden(f, resource);
    assert.equal((await f.read()).items[0].reason, 'clusterDenied');
  }
  f.auth.deny = '';
  assert(!f.calls.some((c) => c.includes('/iacstacks/')));
  const item = (await f.read()).items[0];
  assert.equal(item.state, 'Verified');
  const other = f.login('user:default/bob');
  await assert.rejects(f.read(item.handle, other));
  await assert.rejects(f.read('b'.repeat(64)));
  assert.equal((await f.read(item.handle, f.login(actor, false))).items[0].state, 'unknown');
  f.p.access.push(f.p.access[0]);
  await hidden(f, 'overlapping scopes');
  f.p.access.pop();
  f.store.config.tenant = 'other';
  await assert.rejects(f.read());
  f.store.config.tenant = 'lab';
  const original = f.c.call;
  f.c.call = async (...args) => {
    const r = await original(...args);
    if (args[0].includes('/iacstacks/')) f.auth.deny = 'iacstacks';
    return r;
  };
  await hidden(f, 'revoked after GET');
  await f.submit();
  assert.equal(f.sends(), 1);
});
test('D5-08 admission and exact raw bytes, UID and generation must be unique across requests', async (t) => {
  const f = await load(t),
    fact = f.fact,
    claim = fact.admissions[0],
    other = 'd'.repeat(64);
  await changes(f, fact, {
    request: randomUUID(),
    stamp: other,
    task: 'someone-else',
    destination: 'other',
    admissions: [],
  });
  await changes(f, claim, {
    name: 'different',
    namespace: 'elsewhere',
    cluster: 'another',
    kind: 'IaCStackComposition',
    uid: randomUUID(),
    generation: 2,
    digest: other,
    admittedSpec: other,
    ordinary: undefined,
  });
  await changes(f, claim.ordinary!, {
    installation: other,
    source: other,
    path: 'another.yaml',
    revision: 'd'.repeat(40),
    attempt: undefined,
  });
  await changes(f, f.stack.metadata, {
    deletionTimestamp: date(),
    name: 'other',
    namespace: 'other',
    uid: randomUUID(),
    generation: 2,
    annotations: {},
  });
  await changes(f, f.stack, {
    apiVersion: 'iacstack.io/v1beta1',
    spec: { ...f.stack.spec, unknown: true },
  });
  await changes(f, f.status, { observedGeneration: 3, conditions: [], execution: undefined });
  await changes(f, f.status.conditions[0], {
    observedGeneration: 0,
    status: 'False',
    reason: 'NoChanges',
  });
  fact.admissions.push(claim);
  await hidden(f, 'duplicate');
  fact.admissions.pop();
  f.store.config.observations = [fact, { ...fact, request: randomUUID() }];
  await hidden(f, 'other request same UID');
  f.store.config.observations = [fact, fact];
  await hidden(f, 'two attestations');
});
test('D5-09 same handle with no Git reader, optional verified merge, stale observations and contradictory content', async (t) => {
  const f = await load(t),
    claim = f.fact.admissions[0],
    o = claim.ordinary!,
    head = 'c'.repeat(40),
    commit = o.revision;
  const detail = await f.read(),
    handle = detail.items[0].handle;
  assert.equal(detail.proposal?.source, 'flow');
  assert.equal(detail.items[0].state, 'Verified');
  assert(!JSON.stringify(detail).includes('NEVER_DISCLOSE'));
  assert(!JSON.stringify(detail).includes(f.status.execution.authorization));
  const review = {
    number: 42,
    head,
    approvedHead: head,
    base: 'a'.repeat(40),
    approval: 'approved' as const,
    at: date(),
    merge: { head, commit, at: date(-5) },
  };
  f.fact.review = review;
  assert.equal((await f.read()).git, undefined);
  o.integrated = {
    number: 42,
    base: 'a'.repeat(40),
    head,
    commit,
    target: 'git.intra.example/platform/infra@main',
    files: fingerprint([{ path: o.path, digest: claim.digest }]),
    independentlyVerified: true,
  };
  claim.sync = { revision: commit, at: date() };
  const merged = await f.read(handle);
  assert.equal(merged.git, 'merged');
  assert.equal(merged.items[0].state, 'Verified');
  await changes(f, review, { approvedHead: commit, number: 17, base: head });
  await changes(f, review.merge, { head: commit, commit: head });
  await changes(f, o.integrated, { target: 'other', files: 'b'.repeat(64), head: commit });
  await changes(f, claim.sync, { revision: head });
  review.at = date(-400);
  claim.sync.at = date(-400);
  const stale = await f.read(handle);
  assert.equal(stale.git, undefined);
  assert(!('sync' in stale.items[0]));
  assert.equal(stale.items[0].state, 'Verified');
  delete f.fact.review;
  delete claim.sync;
  delete o.integrated;
  assert.equal((await f.read(handle)).items[0].state, 'Verified');
  assert.equal(f.sends(), 1);
});
test('D5-10/11 different attempt, snapshot, intent, decision or technical grant never verifies', async (t) => {
  const f = await load(t),
    x = f.status.execution,
    other = 'a'.repeat(64);
  await changes(f, x, {
    workflowUID: randomUUID(),
    sequence: 2,
    attempt: 1,
    workflow: 'other',
    workflowRef: 'other',
    intentHash: other,
    trigger: 'ManualRetry',
    runRequest: {},
    retryRequest: {},
    authorization: other,
    approvalState: 'Accepted',
    approvalDeliveredAt: date(5),
    grant: undefined,
    invalidContract: true,
  });
  await changes(f, x.intent, {
    generation: 2,
    operation: 'destroy',
    inputs: { altered: true },
    runRequest: {},
    revisionAnnotation: 'd'.repeat(40),
  });
  await changes(f, x.integration, {
    namespace: 'other',
    serviceAccountName: 'other',
    engine: 'tekton',
    reviewDigest: false,
    controllerClaim: false,
    authorizationRequired: false,
  });
  await changes(f, f.status.capabilities, {
    engine: 'tekton',
    alias: 'other',
    generation: 2,
    integrationHash: other,
    intentHash: other,
    reviewDigest: false,
    managedApproval: false,
    claimProtocol: 'LegacyPatch',
  });
  await changes(f, x.resolvedSource, { reference: 'other', binding: '' });
  await changes(f, x.reviewBinding, {
    sequence: 2,
    workflowUID: randomUUID(),
    planID: other,
    nodeID: 'other',
    observedGeneration: 2,
  });
  await changes(f, x.approval.preview, { workflowUID: randomUUID(), sha256: other });
  await changes(f, x.acceptedApproval, {
    recordUID: '',
    recordName: 'other',
    planID: other,
    decision: 'Reject',
    reviewDigest: other,
  });
  await changes(f, x.grant, { expiresAt: date(-8), token: other, id: other });
  await changes(f, f.status.claim, {
    grantID: other,
    workflowUID: randomUUID(),
    intentHash: other,
    authorization: other,
    acceptedAt: date(-30),
  });
  await changes(f, f.status, { claim: undefined, result: { outcome: 'NoChanges' } });
});
test('D5-11/12 pending, accepted, delivered, rejected, expired, authorized and applying are distinct', async (t) => {
  const f = await load(t),
    x = f.status.execution,
    cond = f.status.conditions[0];
  const state = async (state: string, approval?: string) => {
    const row = await f.read();
    assert.equal(row.items[0].state, state);
    assert.equal(Reflect.get(row.items[0], 'approval'), approval);
  };
  const receipt = x.acceptedApproval,
    delivered = x.approvalDeliveredAt,
    claim = f.status.claim,
    grant = x.grant;
  Object.assign(cond, { type: 'Reconciling', reason: 'Applying' });
  Object.assign(x, {
    phase: 'Applying',
    finishedAt: undefined,
    result: undefined,
    reason: undefined,
    closure: 'Active',
  });
  await state('Applying', 'Approved');
  Object.assign(f.status, { claim: undefined });
  await hidden(f, 'applying without claim');
  x.phase = cond.reason = 'AuthorizationRequested';
  await state('Authorization requested', 'Approved');
  Object.assign(x, { authorization: undefined, grant: undefined, phase: 'Waiting' });
  Object.assign(cond, { type: 'ExecutionWaiting', reason: 'Waiting' });
  x.acceptedApproval.decision = 'Reject';
  await state('waiting', 'Rejected');
  receipt.decision = 'Approve';
  Object.assign(x, { approvalState: 'Accepted', approvalDeliveredAt: undefined });
  x.approval.pending = true;
  Object.assign(x.reviewBinding, { state: 'Current', reason: 'Bound' });
  await state('waiting', 'Decision accepted');
  Object.assign(x, { approvalState: 'Pending', acceptedApproval: undefined });
  await state('approval', 'Pending');
  await changes(f, x.reviewBinding, {
    state: 'Invalid',
    expiresAt: date(-1),
    nodeID: 'other',
    stackUID: randomUUID(),
  });
  Object.assign(f.status, { claim });
  Object.assign(x, { grant, authorization: grant.token });
  await hidden(f, 'premature claim');
  Object.assign(f.status, { claim: undefined });
  Object.assign(x, { grant: undefined, authorization: undefined });
  x.approval.expiresAt = x.reviewBinding.expiresAt = date(-2);
  await hidden(f, 'expired pending');
  x.approvalState = 'Expired';
  Object.assign(x.reviewBinding, { state: 'Invalid', reason: 'Expired' });
  await state('waiting', 'Expired');
  Object.assign(x, { approvalDeliveredAt: delivered });
  await hidden(f, 'contradictory expiry');
});
test('D5-12 require confirmed terminal conditions and separate no changes, failure and queue', async (t) => {
  const f = await load(t),
    x = f.status.execution,
    cond = f.status.conditions[0];
  await changes(f, x, {
    closure: 'Unknown',
    observationEndedAt: date(-1),
    finishedAt: undefined,
    result: 'Failed',
    phase: 'Running',
    reason: 'NoChanges',
  });
  Object.assign(f.status, { claim: undefined });
  for (const k of [
    'approval',
    'approvalState',
    'approvalExpected',
    'approvalDeliveredAt',
    'reviewBinding',
    'acceptedApproval',
    'grant',
    'authorization',
  ])
    Reflect.deleteProperty(x, k);
  x.reason = cond.reason = 'NoChanges';
  assert.equal((await f.read()).items[0].state, 'No changes');
  x.phase = x.result = cond.type = 'Failed';
  x.reason = cond.reason = 'ExecutionFailed';
  assert.equal((await f.read()).items[0].state, 'failed');
  Object.assign(x, {
    closure: 'Active',
    result: undefined,
    reason: undefined,
    finishedAt: undefined,
    phase: 'Running',
  });
  Object.assign(cond, { type: 'Reconciling', reason: 'Running' });
  assert.equal((await f.read()).items[0].state, 'running');
  x.phase = 'Pending';
  assert.equal((await f.read()).items[0].state, 'pending');
  delete f.fact.admissions[0].ordinary!.attempt;
  Reflect.deleteProperty(x, 'workflowUID');
  assert.equal((await f.read()).items[0].state, 'pending');
});
test('D5-07 group observer needs current membership and an individual grant, handles stay personal', async (t) => {
  const f = await ordinaryFixture((fn) => t.after(fn), undefined, true);
  const { verifyGroups } = await import('../plugins/backend/src/index');
  const group = 'group:default/payments',
    other = 'group:default/orders',
    peer = 'user:default/bob';
  const member = (uid: string) => async (namespace: string, name: string) => ({
    kind: 'Group',
    metadata: { name, namespace, uid },
    relations: [{ type: 'hasMember', targetRef: peer }],
  });
  await verifyGroups(f.config, peer, new Set([group]), member('uid0'));
  await assert.rejects(verifyGroups(f.config, peer, new Set([group]), member('recycled')));
  const first = await f.read(),
    second = await f.read(undefined, f.login(peer));
  assert.equal(second.items[0].state, 'Verified');
  assert.notEqual(first.items[0].handle, second.items[0].handle);
  await assert.rejects(f.read(first.items[0].handle, f.login(peer)));
  await assert.rejects(f.read(undefined, f.login(peer, true, [other])));
  await assert.rejects(f.read(undefined, f.login(peer, true, [])));
  assert.throws(() => f.login(peer, true, [other, group]));
  assert.equal((await f.store.list(f.login(peer, true, [other]), { group: other })).total, 0);
  assert.equal(f.sends(), 1);
});
