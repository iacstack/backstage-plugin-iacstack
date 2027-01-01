import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Dependents } from '../plugins/frontend/src/Portal';
import { Governance } from '../plugins/frontend/src/Operations';
import {
  Row,
  Step,
  diagnosis,
  scopeView,
  health,
  downstream,
  technical,
  versionDiff,
  time,
} from '../plugins/frontend/src/model';
test('version review keeps exact indentation, separates insertions and deletions and handles CRLF', () => {
  assert.equal(versionDiff('a\r\n  v1\r\nb\r\n', 'a\n  v2\nb\n'), '@@ -2,1 +2,1 @@\n-  v1\n+  v2');
  assert.equal(versionDiff('a', 'b\na'), '@@ -0,0 +1,1 @@\n+b');
  assert.equal(versionDiff('a\nb', 'a'), '@@ -2,1 +1,0 @@\n-b');
  assert.equal(versionDiff('a', 'a\n'), 'No line changes');
});
import { access, Scope } from '../plugins/backend/src/access';
const row = (name: string, dependencies: string[] = [], patch: Partial<Row> = {}): Row => ({
  name,
  dependencies,
  cluster: 'kind',
  namespace: 'payment',
  uid: name,
  environment: 'prod',
  team: 'pay',
  entities: ['system:default/pay'],
  mode: 'Continuous',
  drift: 'Detected',
  reason: 'DriftDetected',
  state: 'drift',
  generation: 2,
  current: true,
  policy: 'Unknown',
  ...patch,
});
test('deduplicate drift reasons preserving useful unknowns and distinct diagnostics', () => {
  assert.equal(diagnosis(row('a')), 'Drift Detected');
  assert.equal(diagnosis(row('a', [], { drift: 'Unknown' })), 'DriftDetected · Drift Unknown');
  assert.equal(
    diagnosis(row('a', [], { reason: 'ExternalChange' })),
    'ExternalChange · Drift Detected',
  );
  assert.notEqual(time('2026-05-04T07:00:00Z', 'pt-BR'), time('2026-05-04T07:00:00Z', 'en-US'));
});
test('downstream diamond, stale, cycle, partial inventory and unrelated blocking dependency', () => {
  const r = row('network'),
    dep = { state: 'pending', reason: 'DependencyBlocked' };
  const rows = [
    r,
    row('db', ['network'], dep),
    row('ec2', ['network', 'db'], { ...dep, current: false }),
    row('nginx', ['db', 'ec2'], { state: 'ready' }),
    row('restricted', ['network'], { namespace: 'orders' }),
  ];
  const v = downstream(rows, r);
  assert.equal(v.cycle, false);
  assert.deepEqual(
    v.result.map((x) => [x.row.name, x.direct, x.blocked]),
    [
      ['db', true, true],
      ['ec2', true, false],
      ['nginx', false, false],
    ],
  );
  assert.equal(downstream(rows, rows[3]).result.length, 0);
  const cyclic = [...rows, row('cycle', ['missing', 'nginx'])];
  cyclic[0] = row('network', ['cycle']);
  const bad = downstream(cyclic, cyclic[0]);
  assert.ok(bad.partial && bad.cycle);
  assert.equal(bad.result.length, 4);
  const html = renderToStaticMarkup(
    createElement(Dependents, { row: r, rows: cyclic, partial: true, select: () => undefined }),
  );
  assert.doesNotMatch(html, /restricted|missing|No declared dependents/);
  assert.match(html, /another prerequisite/);
});
test('one cluster status preserves forbidden, unavailable and partial namespaces and confines entity views', () => {
  const groups = ['Connected', 'Forbidden', 'Unavailable', 'Partial'].map((status, i) => ({
    ...row(String(i)),
    namespace: String(i),
    mine: i < 2,
    entities: i === 1 ? ['other'] : ['this'],
    status,
  }));
  const result = health(groups);
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'Partial');
  assert.equal(result[0].scopes.length, 4);
  assert.equal(scopeView(groups).groups.length, 2);
  assert.equal(scopeView(groups, 'this').groups.length, 1);
  assert.equal(scopeView(groups, 'this', true).groups.length, 3);
  assert.equal(scopeView(groups, 'other', true).groups.length, 1);
  assert.equal(scopeView(groups.map((g) => ({ ...g, mine: undefined }))).mapped, false);
  const scopes = ['a', 'b', 'c'].map((k) => ({
    groups: ['group:default/' + k],
    grants: [{ user: 'user:default/joe', actions: ['fleet'] }],
  })) as Scope[];
  for (const groups of [['a', 'b'], ['b'], []]) {
    const a = access(
      scopes,
      'user:default/joe',
      new Set(['fleet']),
      new Set(groups.map((k) => 'group:default/' + k)),
    );
    assert.equal(a.filter((t) => t.mine).length, groups.length);
    assert.equal(a.length, groups.length);
  }
  assert.equal(
    access(scopes, 'user:default/else', new Set(['fleet']), new Set(['group:default/a'])).length,
    0,
  );
});
test('separate human gate and policy evaluation, retain failed internal nodes', () => {
  for (const policy of ['Unknown', 'Deny', 'RequireApproval']) {
    const html = renderToStaticMarkup(
      createElement(Governance, {
        row: row('a', [], { approval: 'Pending', policy }),
        managed: policy !== 'Deny',
      }),
    );
    assert.match(html, /Human review/);
    assert.match(html, /Policy evaluation/);
    assert.doesNotMatch(html, /Not configured|Not evaluated/);
    if (policy === 'Unknown') assert.match(html, /manual gate may still apply/);
  }
  for (const type of ['Pod', 'Suspend', 'Steps', 'StepGroup', 'DAG', 'Retry']) {
    assert.equal(
      technical({ type, phase: 'Succeeded' } as Step),
      !['Suspend', 'Pod'].includes(type),
    );
    assert.equal(technical({ type, phase: 'Failed' } as Step), false);
  }
});
