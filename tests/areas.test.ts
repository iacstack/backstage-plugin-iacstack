import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, settings, type Client, type Verb } from '../plugins/backend/src/access';
import { areas, pendingTarget, permitsArea, router } from '../plugins/backend/src/router';
import express from 'express';
import { once } from 'node:events';
import { stack } from './evidence-fixture';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';
import { binding, checkBinding, checkedYaml, registry } from '../plugins/backend/src/offering';
import { areaNames } from '../plugins/frontend/src/model';

const read = (p: string) => readFileSync('examples/catalog/' + p, 'utf8');
const grants: Record<string, Verb[]> = {
  operator: ['fleet', 'detail', 'run', 'requests'],
  designer: ['fleet', 'design'],
  requester: ['fleet', 'consume'],
  reviewer: ['fleet', 'detail', 'execution', 'review', 'artifact', 'decide'],
};
const [scope] = settings.parse([
  {
    api: 'https://example.org',
    cluster: 'east',
    namespace: 'ops',
    team: 'payment',
    environment: 'lab',
    entities: [],
    groups: ['group:default/payment'],
    argo: 'https://argo.example.org',
    artifacts: ['review'],
    deployment: { namespace: 'platform', name: 'portal', version: 'v0.6.0' },
    catalog: {
      owner: 'example',
      repository: 'gitops',
      module: 'https://github.com/example/modules',
      branch: 'main',
      registry: parse(read('registry.yaml')),
    },
    grants: Object.entries(grants).map(([name, actions]) => ({
      user: 'user:default/' + name,
      identity: 'portal:' + name,
      tokenFile: 'unused',
      actions,
      targets: [{ name: 'agent', workflow: 'manual', authorizedRunner: 'v0.6.0', values: {} }],
    })),
  },
]);
function principal(name: string, without?: Verb) {
  return access(
    [scope],
    'user:default/' + name,
    new Set(
      Object.values(grants)
        .flat()
        .filter((v) => v !== without),
    ),
    new Set(['group:default/payment']),
  )[0];
}
test('area menu and API use effective permissions per scope, never ownership', () => {
  assert.deepEqual(Object.keys(areaNames), [...areas, 'myRequests']);
  for (const [name, area] of Object.entries({
    operator: '',
    designer: 'studio',
    requester: 'catalog',
    reviewer: 'review',
  })) {
    const a = principal(name);
    assert.equal(a.mine, true);
    assert.deepEqual(
      areas.filter((k) => permitsArea(a, k)),
      ['operations', area].filter(Boolean),
    );
    assert.equal(
      areas.some((k) => permitsArea(principal(name, 'fleet'), k)),
      false,
    );
  }
  assert.equal(principal('outsider'), undefined);
  for (const v of grants.reviewer)
    assert.equal(permitsArea(principal('reviewer', v), 'review'), false);
  assert.equal(permitsArea(principal('requester', 'consume'), 'catalog'), false);
  assert.equal(permitsArea(principal('designer', 'design'), 'studio'), false);
});
test('review queue excludes stale, suspended, closed and off-target observations', () => {
  const a = principal('reviewer') as Client;
  assert.equal(permitsArea({ ...a, scope: { ...scope, artifacts: [] } }, 'review'), false);
  const pending = structuredClone(stack);
  pending.status.conditions = [{ type: 'ExecutionWaiting', status: 'True', observedGeneration: 1 }];
  assert.equal(pendingTarget(a, pending), true);
  const expired = structuredClone(pending);
  expired.status.execution!.approval!.expiresAt = '2000-01-01T00:00:00Z';
  assert.equal(pendingTarget(a, expired), false);
  assert.equal(pendingTarget({ ...a, scope: { ...scope, artifacts: [] } }, pending), false);
  for (const change of [
    { metadata: { ...pending.metadata, generation: 2 } },
    { metadata: { ...pending.metadata, name: 'other' } },
    { spec: { ...pending.spec, suspend: true } },
    { spec: { ...pending.spec, workflowRef: { name: 'other' } } },
    {
      status: {
        ...pending.status,
        execution: { ...pending.status.execution!, approvalState: 'Delivered' },
      },
    },
  ])
    assert.equal(pendingTarget(a, { ...pending, ...change }), false);
});
test('direct area and catalog routes deny cross-persona access before token or repository reads', async (t) => {
  const app = express();
  let a = principal('operator');
  app.use(
    router(
      async () => ({ user: a.grant.user, access: [a] }),
      async () => {
        throw Error('Unexpected SCM call');
      },
    ),
  );
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const get = async (path: string, body?: unknown) => {
    const res = await fetch(
      'http://127.0.0.1:' + address.port + '/v1/' + path,
      body
        ? {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-iacstack-action': 'confirm' },
            body: JSON.stringify(body),
          }
        : {},
    );
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    const result = await res.json();
    assert.deepEqual(Object.keys(result), ['error']);
    return res.status;
  };
  for (const area of ['studio', 'review', 'catalog'])
    assert.equal(await get('fleet?area=' + area), 403);
  for (const key of ['admin', 'studio&area=review', ''])
    assert.equal(await get('fleet?area=' + key), 400);
  assert.equal(await get('catalog/east/ops/search'), 403);
  a = principal('requester');
  assert.equal(await get('catalog/east/ops/bindings'), 403);
  assert.equal(await get('catalog/east/other/search'), 403);
  const target = { cluster: 'east', namespace: 'ops' };
  assert.equal(await get('catalog/simulate', { ...target, mode: 'design' }), 403);
  assert.equal(await get('catalog/preview', { ...target, mode: 'design' }), 403);
  a = principal('designer');
  assert.equal(await get('catalog/preview', { ...target, mode: 'consume' }), 403);
});
test('engine is part of a reviewed tuple and existing v0.2.0 pins still open', () => {
  const r = registry.parse(parse(read('registry.yaml')));
  const def = checkedYaml(read('offerings/ec2-linux/v1.yaml'));
  assert.equal(def.kind, 'Offering');
  checkBinding(def, r);
  const pinned = binding.parse({ ...def.source, engine: 'opentofu' });
  const policy = { ...r, bindings: [pinned] };
  checkBinding({ ...def, source: pinned }, policy);
  for (const engine of [undefined, 'terraform', 'ansible'])
    assert.throws(() => checkBinding({ ...def, source: { ...pinned, engine } }, policy));
  assert.throws(() => binding.parse({ ...pinned, engine: 'run arbitrary code' }));
});
