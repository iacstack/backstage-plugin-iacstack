import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { topology, Row, driftLabel, time } from '../plugins/frontend/src/model';
import { apiVersion, stackSchema, summary } from '../plugins/backend/src/contract';
import { Badge, Pager } from '../plugins/frontend/src/Portal';
const row = (name: string, dependencies: string[] = [], cluster = 'east') =>
  ({ name, dependencies, cluster, namespace: 'ops', uid: name + cluster }) as Row;
test('OnDemand display changes only current observations without a drift signal', () => {
  const observation = (
    mode: string,
    generation: number | undefined,
    driftPending?: boolean,
    type = 'Idle',
  ) =>
    summary(
      stackSchema.parse({
        apiVersion,
        kind: 'IaCStack',
        metadata: {
          name: 'orders',
          namespace: 'ops',
          uid: 'u',
          generation: 2,
          resourceVersion: '5',
        },
        spec: { reconciliation: { mode }, sourceRef: { repository: 'local', path: 'orders' } },
        status: {
          conditions: [{ type, status: 'True', observedGeneration: generation }],
          driftPending,
        },
      }),
    );
  const idle = observation('OnDemand', 2);
  assert.equal(driftLabel(idle), 'N/A');
  assert.equal(idle.drift, 'Unknown');
  assert.equal(driftLabel(observation('OnDemand', 2, true)), 'Detected');
  assert.equal(driftLabel(observation('OnDemand', 2, undefined, 'DriftDetected')), 'Detected');
  assert.equal(driftLabel(observation('OnDemand', 2, false)), 'Not reported');
  assert.equal(driftLabel(observation('OnDemand', 1, true)), 'Stale');
  assert.equal(driftLabel(observation('OnDemand', undefined)), 'Unknown');
  assert.equal(driftLabel(observation('OnDemand', 2, undefined, 'Unexpected')), 'Unknown');
  assert.equal(driftLabel(observation('Continuous', 2, undefined, 'Ready')), 'Unknown');
  assert.equal(driftLabel(observation('Other', 2)), 'Unknown');
});
test('the English UI keeps local time and formats missing dates safely', () => {
  assert.equal(time(new Date(2026, 11, 24, 0, 1, 2).toISOString()), 'Dec 24, 00:01:02');
  assert.equal(time(new Date(2026, 6, 8, 17, 0, 4).toISOString()), 'Jul 8, 17:00:04');
  assert.equal(time(), '—');
  assert.equal(time('invalid'), '—');
});
test('topology follows the local namespace, handles cycles and excludes unconnected peers', () => {
  const a = row('network'),
    b = row('ec2', ['network']),
    c = row('db', ['network']),
    d = row('ansible', ['ec2', 'db']);
  const result = topology([a, b, c, d, row('other'), row('network', [], 'west')], a);
  assert.deepEqual(result.layers, [[a], [b, c], [d]]);
  a.dependencies = ['ansible'];
  assert.equal(topology([a, b, c, d], a).cycle, true);
});
test('labels render as text, page bounds disable navigation', () => {
  const html = renderToStaticMarkup(
    createElement(Badge, { value: '<img src=x onerror=alert(1)>' }),
  );
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.equal(
    renderToStaticMarkup(createElement(Pager, { page: 0, total: 3, change: () => {} })).match(
      /disabled/g,
    )?.length,
    2,
  );
});
