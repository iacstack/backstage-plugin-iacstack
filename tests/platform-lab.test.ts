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
import { hasHistory, labGrant } from '../plugins/backend/src/requestStore';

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
  async () => {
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
    let uid = capabilitiesUID;
    const call: Call = async (path, method, body) => {
      if (method === 'POST') {
        assert(path.endsWith('/selfsubjectaccessreviews'));
        assert.equal(
          (body as { spec: { resourceAttributes: { verb: string } } }).spec.resourceAttributes.verb,
          'get',
        );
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
                    readyUntil: new Date(Date.now() + 120000).toISOString(),
                  }
                : vector('catalog'),
            ),
          },
        };
      }
      if (path === prefix(namespace) + 'iacstackcompositions/payments-db') return ready;
      assert.equal(path, prefix(namespace) + 'iacstacks/' + child.name);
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
          uid: child.uid,
          generation: child.generation,
          annotations,
        },
        status: {
          observedGeneration: 2,
          conditions: [{ type: 'Ready', status: 'True', observedGeneration: 2 }],
        },
      };
    };
    const connect = async (a: Access) => ({ ...a, call, base: prefix(namespace), argo: undefined });
    await assert.rejects(prepareLab(principal(), raw, repo, 'lab', connect));
    assert.deepEqual(reads, []);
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
    child.observedGeneration = 1;
    assert(!(await observe()).complete);
    ready.metadata.uid = 'recreated';
    const before = reads.length;
    await assert.rejects(observe());
    assert.equal(reads.length - before, 3);
    assert(!reads.slice(before).some((path) => path.includes('/iacstacks/')));
  },
);
