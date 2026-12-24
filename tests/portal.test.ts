import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { topology, Row } from '../plugins/frontend/src/model';
import { Badge, Pager } from '../plugins/frontend/src/Portal';
const row = (name: string, dependencies: string[] = [], cluster = 'east') =>
  ({ name, dependencies, cluster, namespace: 'ops', uid: name + cluster }) as Row;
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
