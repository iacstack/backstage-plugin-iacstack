import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { manifests, propose } from '../plugins/backend/src/gitops';
import {
  Call,
  Client,
  resources,
  settings,
  candidateImage,
  retryKind,
  retryResource,
} from '../plugins/backend/src/access';
import { Failure, stackSchema } from '../plugins/backend/src/contract';
const sha = 'a'.repeat(40);
const scope = settings.parse([
  {
    cluster: 'east',
    namespace: 'ops',
    environment: 'dev',
    team: 'alpha',
    entities: [],
    api: 'https://kube.example.org',
    deployment: { namespace: 'system', name: 'portal', version: 'v0.6.0', image: candidateImage },
    grants: [],
    catalog: {
      branch: 'main',
      repository: 'infra',
      owner: 'example',
      revision: sha,
      module: 'https://github.com/example/modules',
      templates: ['instance', 'environment'],
      aliases: { network: 'net', ec2: 'server', database: 'db', ansible: 'agent' },
    },
  },
])[0];
const params = { name: 'atlas', size: 'small', environment: 'dev' };
test('versioned catalog templates publish only a proposal', () => {
  for (const p of ['environment', 'instance'] as const) {
    const template = parse(readFileSync('examples/' + p + '.yaml', 'utf8'));
    assert.deepEqual(
      template.spec.steps.map((s: { action: string }) => s.action),
      ['iacstack:propose'],
    );
    const files = manifests(scope, p, params);
    assert.equal(files.length, p === 'environment' ? 4 : 1);
    const stacks = files.map((f) => stackSchema.shape.spec.parse(JSON.parse(f.content).spec));
    assert.equal(stacks[0].sourceRef.version, sha);
    assert.deepEqual(
      stacks.map((s) => s.dependsOn.map((d) => d.name)),
      p === 'environment'
        ? [[], ['atlas-network'], ['atlas-network'], ['atlas-ec2', 'atlas-database']]
        : [[]],
    );
  }
});
test('client cannot supply namespace, revision, target, arbitrary path or shell', () => {
  for (const patch of [
    { namespace: 'other' },
    { environment: 'prod' },
    { name: '../root' },
    { workflowRef: 'other' },
    { size: 'large' },
    { command: 'run' },
    { revision: 'main' },
  ])
    assert.throws(() => manifests(scope, 'instance', { ...params, ...patch }));
});
const absent = () => {
  throw new Failure(404, 'NotFound');
};
const call: Call = async (path) => {
  if (path === '/apis/iacstack.io/v1alpha1')
    return {
      groupVersion: 'iacstack.io/v1alpha1',
      resources: [
        ...Object.values(resources).map((name) => ({ name })),
        { name: retryResource, kind: retryKind, namespaced: true, verbs: ['get', 'create'] },
      ],
    };
  if (path.includes('/deployments/'))
    return {
      metadata: { generation: 2 },
      status: { observedGeneration: 2, updatedReplicas: 1, readyReplicas: 1, replicas: 1 },
      spec: {
        replicas: 1,
        template: {
          spec: {
            containers: [{ name: 'controller', image: candidateImage }],
          },
        },
      },
    };
  return absent();
};
const c = { scope, allowed: () => true, call, base: '/ops/' } as unknown as Client;
test('authorization and compatibility precede review publication', async () => {
  let writes = 0;
  const github: import('../plugins/backend/src/scm').Review = {
    async read() {
      throw Error('unexpected');
    },
    async publish(change) {
      writes++;
      assert.match(change.head, /^iacstack\/[a-f0-9]{32}$/);
      assert.equal(change.reserved.length, 12);
      return 'https://github.com/example/infra/pull/19';
    },
  };
  const result = await propose(c, 'environment', params, 'task', github);
  assert.equal(result.url, 'https://github.com/example/infra/pull/19');
  await assert.rejects(
    propose({ ...c, allowed: () => false }, 'instance', params, 'task', github),
    /Forbidden/,
  );
  await assert.rejects(
    propose(
      { ...c, call: async (path) => (path.startsWith('/ops/') ? {} : call(path)) },
      'instance',
      params,
      'task',
      github,
    ),
    /AlreadyExists/,
  );
  await assert.rejects(
    propose(c, 'instance', params, 'task', {
      ...github,
      publish: async () => {
        throw new Failure(503, 'Unavailable');
      },
    }),
    /Unavailable/,
  );
  assert.equal(writes, 1);
});
