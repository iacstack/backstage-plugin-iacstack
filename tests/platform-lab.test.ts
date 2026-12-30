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
  JSON.parse(readFileSync('conformance/controller/0.9.0/763baf9/' + file + '.json', 'utf8'));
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
    let history = 'v1';
    let executionHistory: unknown;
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
          executionHistory,
          observedGeneration: 2,
          conditions: [{ type: 'Ready', status: 'True', observedGeneration: 2 }],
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
      'missing, expired, invalid, forbidden and disabled attempts stay separate from current readiness',
      async () => {
        const retained = vector('history');
        retained.items[0].composition.renderDigest = renderDigest;
        retained.items[0].recordedAt = new Date(1000).toISOString();
        retained.items[0].expiresAt = new Date(2000).toISOString();
        for (const [data, availability] of [
          [undefined, 'Unavailable'],
          [retained, 'Expired'],
          [{ ...retained, stackUID: 'private-detail' }, 'Unavailable'],
        ] as const) {
          executionHistory = data;
          const view = await detail();
          assert.equal(view.composition?.complete, true);
          assert.equal(view.reason, undefined);
          const attempts = view.composition?.children[0].attempts;
          assert.equal(attempts?.availability, availability);
          assert.deepEqual(attempts?.items, []);
          assert(!JSON.stringify(view).includes('private-detail'));
        }
        executionHistory = retained;
        const restricted = principal({
          ...scope,
          platformLab: { ...profile, managerSHA256: binary },
          grants: [
            { ...grant, actions: grant.actions.filter((a) => a !== 'requests.readAttempts') },
          ],
        });
        const denied = (await detail(restricted)).composition;
        assert(denied?.complete && 'historyReason' in denied && !denied.children[0].attempts);
        assert.equal(denied.historyReason, 'attemptsDenied');
        assert(!JSON.stringify(denied).includes('Expired'));
        history = 'disabled';
        const disabled = (await detail()).composition;
        assert(disabled?.complete && 'historyReason' in disabled && !disabled.children[0].attempts);
        assert.equal(disabled.historyReason, 'attemptsDisabled');
        assert.deepEqual(disabled.children[0].impacts, []);
      },
    );
    executionHistory = undefined;
    assert.deepEqual(await store.timeline(p, id), events);
    assert.equal((await store.lookup(p, id)).row.status, 'awaitingReadback');
    history = 'v1';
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
