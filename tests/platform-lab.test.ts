import { fingerprint } from '../plugins/backend/src/flow';
import { pins091 } from '../plugins/backend/src/ordinaryProfile';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  labRevision,
  prefix,
  settings,
  type Access,
  type Call,
} from '../plugins/backend/src/access';
import { session } from '../plugins/backend/src/libraries';
import { sha256 } from '../plugins/backend/src/offering';
import { labAccess, prepareLab } from '../plugins/backend/src/platformLab';
import { compositionProgress } from '../plugins/backend/src/platformRead';
import knex from 'knex';
import { Local } from './localSqlite';
import { Failure } from '../plugins/backend/src/contract';
import { requestDetail } from '../plugins/backend/src/requests';
import {
  hasHistory,
  labGrant,
  journalSettings,
  openStore,
} from '../plugins/backend/src/requestStore';

const vector = (file: string) =>
  JSON.parse(readFileSync('conformance/controller/0.9.0/81e31b0/' + file + '.json', 'utf8'));
const user = 'user:default/test',
  capabilitiesUID = randomUUID(),
  cluster = 'test',
  namespace = 'payments';
const request = vector('request'),
  pin = { ...request.spec.templateRef, commit: 'c'.repeat(40) };
const grant = {
  identity: 'portal:test',
  tokenFile: 'unused',
  user,
  actions: [
    'consume',
    'observeIntent',
    'submitIntent',
    'requests.readOwn',
    'requests.readAttempts',
    'requests.readImpact',
  ],
};
const profile = {
  profile: 'lab',
  hostVerified: true,
  revision: labRevision,
  managerPID: process.pid,
  managerSHA256: 'a'.repeat(64),
  capabilitiesUID,
  expires: new Date(Date.now() + 1800000).toISOString(),
  audience: 'payments-public',
  configRevision: 'demo',
  pins: [pin],
  direct: { kind: 'IaCStackComposition', exclusive: true, admissionVerified: true },
};
const scope = {
  cluster,
  namespace,
  environment: 'test',
  team: 'payments',
  entities: [],
  api: 'https://127.0.0.1:3001',
  caFile: 'unused',
  grants: [grant],
  deployment: { name: 'dev', namespace: 'platform', version: 'v0.9.0' },
  platformLab: profile,
};
const git = {
  owner: 'test',
  repository: 'infra',
  branch: 'main',
  module: 'https://github.com/test/modules',
};
const principal = (s = scope) => {
  const scopes = settings.parse([s]);
  return session(
    { scopes, catalogs: [] },
    user,
    new Set(scopes[0].grants[0].actions),
    new Set<string>(),
  );
};
test('lab is explicit, isolated, expiring and cannot mix Git, ordinary or privileged delivery', () => {
  for (const change of [
    { api: 'https://kubernetes.example.org' },
    { catalog: git },
    { deployment: { ...scope.deployment, version: 'v0.8.7' } },
    { grants: [{ ...grant, actions: [...grant.actions, 'run'] }] },
    ...[
      { hostVerified: false },
      { profile: 'release' },
      { revision: 'a'.repeat(40) },
      { pins: [pin, pin] },
      { direct: { ...profile.direct, kind: 'IaCStack' } },
      { direct: undefined },
    ].map((d) => ({ platformLab: { ...profile, ...d } })),
  ]) {
    assert.throws(() => settings.parse([{ ...scope, ...change }]));
  }
  assert.doesNotThrow(() =>
    settings.parse([
      {
        ...scope,
        catalog: git,
        grants: [{ ...grant, actions: grant.actions.filter((a) => a !== 'submitIntent') }],
        platformLab: { ...profile, direct: undefined },
      },
    ]),
  );
  const p = principal();
  assert(hasHistory(p));
  assert.throws(() => labAccess(p, cluster, 'elsewhere'));
  for (const expires of [new Date(0), new Date(Date.now() + 7200000)]) {
    const expired = principal({
      ...scope,
      platformLab: { ...profile, expires: expires.toISOString() },
    });
    assert(!hasHistory(expired));
    assert.throws(() => labAccess(expired, cluster, namespace));
  }
  const revoked = principal({
    ...scope,
    grants: [{ ...grant, actions: grant.actions.filter((a) => a !== 'observeIntent') }],
  });
  assert(!hasHistory(revoked));
  assert.throws(() => labAccess(revoked, cluster, namespace));
  const other = principal({ ...scope, platformLab: { ...profile, capabilitiesUID: randomUUID() } });
  assert.notEqual(labGrant(p.access[0]).id, labGrant(other.access[0]).id);
});

test(
  'simulated projection checks the live executable digest and API UID before any parent or child read',
  { skip: process.platform !== 'linux' },
  async (t) => {
    // The test process stands in for the locally attested executable. No live Kubernetes.
    const binary = createHash('sha256').update(readFileSync(process.execPath)).digest('hex');
    const p = principal({ ...scope, platformLab: { ...profile, managerSHA256: binary } });
    const raw = {
      cluster,
      namespace,
      mode: 'consume',
      model: 'composition',
      name: request.metadata.name,
      templateRef: request.spec.templateRef,
      parameters: request.spec.parameters,
    };
    const repo = async () => {
      throw Error('unexpected Git');
    };
    const ready = vector('ready'),
      renderDigest = 'e'.repeat(64),
      child = ready.status.children[0];
    ready.status.renderDigest = renderDigest;
    const reads: string[] = [];
    const catalog = vector('catalog');
    let uid = capabilitiesUID;
    let modern = false;
    let history: unknown = vector('capabilities').history;
    let review: unknown = { allowed: true };
    let failure: Error | undefined;
    let liveUID: string = child.uid;
    const call: Call = async (path, method, body) => {
      if (method === 'POST') {
        assert(path.endsWith('/selfsubjectaccessreviews'));
        const { resource, verb } = (
          body as {
            spec: { resourceAttributes: { resource: string; verb: string } };
          }
        ).spec.resourceAttributes;
        assert.equal(verb, 'get');
        if (resource === 'iacstacks') {
          if (review instanceof Error) throw review;
          return { status: review };
        }
        return { status: { allowed: true } };
      }
      reads.push(path);
      const name = path.split('/').at(-1);
      if (name === 'iacstack-capabilities' || name === 'payments-public') {
        const caps = name === 'iacstack-capabilities';
        return {
          apiVersion: 'v1',
          kind: 'ConfigMap',
          metadata: { name, namespace: 'platform', uid },
          data: {
            [caps ? 'capabilities.json' : 'catalog.json']: JSON.stringify(
              caps
                ? {
                    ...vector('capabilities'),
                    ...(modern ? { controllerVersion: 'v0.9.1' } : {}),
                    history,
                    readyUntil: new Date(Date.now() + 120000).toISOString(),
                  }
                : catalog,
            ),
          },
        };
      }
      if (path === prefix(namespace) + 'iacstackcompositions/payments-db') return ready;
      if (name === 'private-child') throw new Failure(403, 'private-detail');
      assert.equal(path, prefix(namespace) + 'iacstacks/' + child.name);
      if (failure) throw failure;
      const annotations = Object.fromEntries(
        Object.entries({
          name: 'payments-db',
          uid: 'parent-1',
          childID: child.id,
          templateCommit: pin.commit,
          templateVersion: pin.version,
          templateDigest: pin.digest,
          renderDigest,
        }).map(([k, v]) => ['iacstack.io/composition-' + k, v]),
      );
      const intent = {
        uid: liveUID,
        stack: child.name,
        namespace,
        generation: 2,
        operation: 'apply',
      };
      const intentHash = fingerprint(intent);
      return {
        apiVersion: ready.apiVersion,
        kind: 'IaCStack',
        metadata: {
          namespace,
          name: child.name,
          uid: liveUID,
          generation: child.generation,
          annotations,
        },
        status: {
          ...(modern
            ? {
                execution: {
                  phase: 'Applying',
                  closure: 'Active',
                  intent,
                  sequence: 1,
                  workflowUID: 'workflow-1',
                  intentHash,
                  workflow: child.name + '-' + intentHash.slice(0, 16) + '-1',
                  drift: true,
                },
                summary: {
                  version: 'v1',
                  stackUID: liveUID,
                  observedGeneration: 2,
                  sequence: 1,
                  workflowUID: 'workflow-1',
                  evidence: 'Current',
                  status: 'Applying',
                  reason: 'DriftDetected',
                  owner: 'Workflow',
                  nextAction: 'Wait',
                  phase: 'Applying',
                  approval: 'NotApplicable',
                  delivery: 'NotApplicable',
                  review: 'NotApplicable',
                  authorization: 'NotRequested',
                  closure: 'Active',
                  effect: 'Unknown',
                  retry: 'Unknown',
                  policy: 'Unknown',
                  outputs: 'Unknown',
                  comparison: 'Unknown',
                  executionData: 'Unknown',
                  drift: 'Detected',
                  driftCondition: 'DriftDetected',
                },
              }
            : {}),
          get executionHistory() {
            throw Error('unexpected history read');
          },
          observedGeneration: 2,
          conditions: [
            {
              type: modern ? 'DriftDetected' : 'Ready',
              reason: modern ? 'DriftDetected' : 'Verified',
              status: 'True',
              observedGeneration: 2,
            },
          ],
        },
      };
    };
    const connect = async (a: Access) => ({ ...a, call, base: prefix(namespace), argo: undefined });
    await assert.rejects(prepareLab(principal(), raw, repo, 'lab', connect));
    assert.equal(reads.length, 0);
    uid = randomUUID();
    await assert.rejects(prepareLab(p, raw, repo, 'lab', connect));
    assert.equal(reads.length, 1);
    uid = capabilitiesUID;
    const { entry, preview } = await prepareLab(p, raw, repo, 'lab', connect);
    assert.equal(preview.specDigest, vector('preview').specDigest);
    const row = {
      ...entry,
      id: randomUUID(),
      task: 'fixture',
      created: '',
      changed: '',
      status: 'awaitingReadback',
    };
    const node = {
      name: 'payments-db',
      generation: 1,
      uid: 'parent-1',
      digest: sha256(preview.files[0].content),
      status: row.status,
      dependencies: '[]',
    };
    const observe = () => compositionProgress(p, 'lab', row, node, repo, connect);
    assert((await observe()).complete);
    const db = knex({
      client: Local,
      connection: { filename: ':memory:' },
      useNullAsDefault: true,
    });
    t.after(() => db.destroy());
    const store = await openStore(
      { getClient: async () => db, migrations: { skip: false } },
      journalSettings.parse({ tenant: 'lab', writesEnabled: true, replayDays: 90 }),
    );
    const id = await store.issue(entry);
    await store.register(entry, id, preview.files, 'lab');
    await store.record(id, row.status, { name: node.name, uid: node.uid, generation: 1 });
    await store.record(id, row.status);
    const events = await store.timeline(p, id);
    const detail = (viewer = p) => requestDetail(store, viewer, id, repo, connect);
    await t.test(
      '0.9.1 existing receipt reads Composition drift without submitIntent',
      async () => {
        const target = {
          ...scope,
          deployment: { ...scope.deployment, version: 'v0.9.1' },
          platformLab: { ...profile, ...pins091, profile: 'lab-091-read', managerSHA256: binary },
        };
        assert.throws(() => principal(target));
        const viewer = principal({
          ...target,
          grants: [{ ...grant, actions: grant.actions.filter((k) => k !== 'submitIntent') }],
        });
        await assert.rejects(prepareLab(viewer, raw, repo, 'lab', connect));
        modern = true;
        ready.status.phase = child.phase = 'DriftDetected';
        child.observedAt = new Date().toISOString();
        try {
          const result = await detail(viewer);
          assert.equal(result.composition?.phase, 'DriftDetected');
          assert.equal(result.composition?.children[0]?.phase, 'DriftDetected');
          assert.equal(result.composition?.complete, false);
          review = { allowed: false };
          const denied = await detail(viewer);
          assert.equal(denied.composition?.phase, 'Unknown');
          assert(!JSON.stringify(denied).includes(child.name));
        } finally {
          modern = false;
          ready.status.phase = child.phase = 'Ready';
          delete child.observedAt;
          review = { allowed: true };
        }
      },
    );
    const incomplete = async (reason: string) => {
      const view = await detail();
      assert.equal(view.status, 'accepted');
      assert.equal(view.items[0].state, 'unknown');
      assert.equal(view.composition?.complete, false);
      assert.equal(view.composition?.phase, 'Unknown');
      assert.deepEqual(view.composition?.children, []);
      assert(view.composition && 'partial' in view.composition);
      assert.equal(view.composition.partial, true);
      assert.equal(view.composition?.reason, reason);
      assert.equal(view.reason, reason);
      assert.equal(view.observedAt, undefined);
      const serialized = JSON.stringify(view);
      for (const value of [child.name, child.uid, 'private-detail', 'executionHistory', 'network'])
        assert(!serialized.includes(value));
    };
    for (const [status, reason] of [
      [403, 'clusterDenied'],
      [409, 'observationConflict'],
      [503, 'unavailable'],
    ] as const) {
      await t.test(
        'child GET ' + status + ' preserves the receipt without disclosing evidence',
        async () => {
          failure = new Failure(status, 'private-detail');
          await incomplete(reason);
        },
      );
    }
    failure = undefined;
    await t.test(
      'self review denial and indeterminate authorization both prevent child GET',
      async () => {
        for (const [result, reason] of [
          [{ allowed: false }, 'clusterDenied'],
          [{ allowed: true, denied: true }, 'clusterDenied'],
          [{ allowed: true, evaluationError: 'private-detail' }, 'unavailable'],
          [new Failure(503, 'private-detail'), 'unavailable'],
        ] as const) {
          review = result;
          const before = reads.length;
          await incomplete(reason);
          assert(!reads.slice(before).some((r) => r.includes('/iacstacks/')));
        }
      },
    );
    review = { allowed: true };
    await t.test(
      'changed identity and untrusted errors never expose a resource or exception',
      async () => {
        liveUID = 'replaced';
        await incomplete('observationConflict');
        liveUID = child.uid;
        failure = new Error('private-detail');
        await incomplete('unavailable');
      },
    );
    failure = undefined;
    await t.test(
      'I6 never reads retained attempts or changes current readiness and journal entries',
      async () => {
        for (history of [undefined, false, 'v1']) {
          const before = reads.length;
          await assert.rejects(prepareLab(p, raw, repo, 'lab', connect));
          assert.equal(reads.length, before + 1);
          assert(reads.at(-1)?.endsWith('/iacstack-capabilities'));
        }
        history = 'disabled';
        const restricted = principal({
          ...scope,
          platformLab: { ...profile, managerSHA256: binary },
          grants: [
            { ...grant, actions: grant.actions.filter((a) => a !== 'requests.readAttempts') },
          ],
        });
        const denied = (await detail(restricted)).composition;
        assert(
          denied?.complete && 'historyReason' in denied && !('attempts' in denied.children[0]),
        );
        assert.equal(denied.historyReason, 'attemptsDenied');
        assert(!JSON.stringify(denied).includes('Expired'));
        const disabled = (await detail()).composition;
        assert(
          disabled?.complete &&
            'historyReason' in disabled &&
            !('attempts' in disabled.children[0]),
        );
        assert.equal(disabled.historyReason, 'attemptsDisabled');
        assert.deepEqual(disabled.children[0].impacts, []);
      },
    );
    assert.deepEqual(await store.timeline(p, id), events);
    assert.equal((await store.lookup(p, id)).row.status, 'awaitingReadback');
    await t.test(
      'mixed visibility hides dependency IDs and prefers denial in either order',
      async () => {
        const extra = { ...child, id: 'network', name: 'private-child', uid: 'hidden-uid' };
        catalog.entries[0].childIDs.push(extra.id);
        catalog.entries[0].dependencies = { database: [extra.id] };
        ready.status.children.push(extra);
        const pair = await prepareLab(p, raw, repo, 'lab', connect);
        const observePair = () =>
          compositionProgress(p, 'lab', { ...row, ...pair.entry }, node, repo, connect);
        const partial = await observePair();
        assert('reason' in partial);
        assert.equal(partial.reason, 'clusterDenied');
        assert(!partial.complete);
        assert.equal(partial.children.length, 1);
        assert.equal(partial.children[0].id, child.id);
        assert.doesNotMatch(
          JSON.stringify(partial),
          /private-child|hidden-uid|network|private-detail/,
        );
        failure = new Failure(503, 'private-detail');
        for (let i = 0; i < 2; i++) {
          ready.status.children.reverse();
          const mixed = await observePair();
          assert('reason' in mixed);
          assert.equal(mixed.reason, 'clusterDenied');
        }
      },
    );
    failure = undefined;
    ready.status.children = [child];
    catalog.entries[0].childIDs = [child.id];
    delete catalog.entries[0].dependencies;
    child.observedGeneration = 1;
    const stale = await observe();
    assert(!stale.complete && 'reason' in stale);
    assert.equal(stale.reason, 'observationConflict');
    assert.equal(stale.children[0].phase, 'Stale');
    ready.metadata.uid = 'recreated';
    const before = reads.length;
    await assert.rejects(observe());
    assert.equal(reads.length - before, 3);
    assert(!reads.slice(before).some((path) => path.includes('/iacstacks/')));
  },
);

test('official direct trial isolates the release manager from I6 and rechecks PID bytes', async () => {
  const published = {
    ...profile,
    profile: 'lab-090-direct',
    revision: 'a9a4388f424331988d95db924b5165f1f4cdeb76',
    managerSHA256: '9561e34b36d2f0b17d33acc7071eac66f9cff34f63e89536fdfd7454bda3e4d9',
  };
  const p = principal({ ...scope, platformLab: published });
  for (const delta of [
    { revision: labRevision },
    { profile: 'lab' },
    { managerSHA256: 'a'.repeat(64) },
    { direct: undefined },
  ]) {
    assert.throws(() => settings.parse([{ ...scope, platformLab: { ...published, ...delta } }]));
  }
  assert.throws(() =>
    settings.parse([{ ...scope, platformLab: published, api: 'https://outside.invalid' }]),
  );
  const { discoverLab } = await import('../plugins/backend/src/platformLab');
  let called = false;
  await assert.rejects(
    discoverLab(labAccess(p, cluster, namespace), async () => {
      called = true;
      throw Error('unexpected API');
    }),
  );
  assert.equal(called, false);
});
