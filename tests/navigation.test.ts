import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  linkTarget,
  pageTarget,
  proposalId,
  traceTask,
  type Navigation,
} from '../plugins/frontend/src/navigation';

const nav: Navigation = {
  search: '?filter=a%26b&area=catalog&proposal=task-1&filter=c',
  hash: '#entry',
  navigate: () => assert.fail('Building a link must not navigate'),
  Link: () => null,
  root: () => '/platform',
  task: ({ taskId }) => '/work/runs/' + taskId,
  template: ({ namespace, templateName }) => '/work/start/' + namespace + '/' + templateName,
};

test('request and list links preserve unrelated keys and hash without carrying a proposal', () => {
  assert.equal(
    linkTarget(nav, { request: 'a/b+c' }),
    '?filter=a%26b&area=myRequests&filter=c&request=a%2Fb%2Bc#entry',
  );
  const detail = { ...nav, search: '?area=myRequests&request=x&x=1&request=y' };
  assert.equal(pageTarget(detail, { request: '' }), '?area=myRequests&x=1#entry');
  assert.equal(pageTarget(detail, { area: 'catalog' }), '?area=catalog&x=1#entry');
  assert.equal(pageTarget(detail, { home: true }), '?x=1#entry');
  assert.equal(
    linkTarget({ ...nav, entity: true }, { request: 'r' }),
    '/platform?filter=a%26b&area=myRequests&filter=c&request=r#entry',
  );
  assert.equal(linkTarget({ ...nav, entity: true, root: undefined }, { request: 'r' }), undefined);
});

test('proposal selection requires exactly one valid opaque task and retains in-area tracking', () => {
  assert.equal(proposalId(nav.search), 'task-1');
  assert.equal(
    pageTarget(nav, { proposal: 'task-2' }),
    '?filter=a%26b&area=catalog&proposal=task-2&filter=c#entry',
  );
  for (const value of [
    '?proposal=',
    '?proposal=x&proposal=y',
    '?proposal=x%2Fy',
    '?proposal=' + 'x'.repeat(129),
  ])
    assert.equal(proposalId(value), undefined);
});

test('verified trace paths and template names resolve through host bindings only', () => {
  assert.equal(traceTask('/create/tasks/id_1'), 'id_1');
  assert.equal(linkTarget(nav, { task: 'id_1' }), '/work/runs/id_1');
  assert.equal(linkTarget(nav, { template: 'instance' }), '/work/start/default/iacstack-instance');
  for (const path of [
    'https://example.org/create/tasks/x',
    '/create/tasks/..',
    '/create/tasks/x?q=1',
    '//create/tasks/x',
  ])
    assert.equal(traceTask(path), undefined);
  assert.equal(linkTarget(nav, { task: '../x' }), undefined);
  assert.equal(linkTarget(nav, { template: '../x' }), undefined);
  assert.equal(linkTarget({ ...nav, task: undefined }, { task: 'id_1' }), undefined);
  assert.equal(linkTarget({ ...nav, template: undefined }, { template: 'instance' }), undefined);
});

test('the shipped frontend keeps host packages out of its direct runtime requirements', async () => {
  const { readFileSync } = await import('node:fs');
  const { dependencies, peerDependencies } = JSON.parse(
    readFileSync('plugins/frontend/package.json', 'utf8'),
  );
  for (const name of ['react', 'react-dom']) assert.ok(peerDependencies[name]);
  for (const name of [
    '@backstage/frontend-plugin-api',
    '@backstage/plugin-catalog-react',
    '@backstage/filter-predicates',
  ])
    assert.ok(dependencies[name]);
  for (const name of [
    '@backstage/frontend-defaults',
    '@backstage/core-plugin-api',
    '@material-ui/core',
    'react-router',
    'react-router-dom',
  ]) {
    assert.equal(dependencies[name], undefined);
    assert.equal(peerDependencies[name], undefined);
  }
});
