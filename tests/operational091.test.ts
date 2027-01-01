import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ordinaryFixture } from './ordinaryFixture';
import { operationalStatus } from '../plugins/backend/src/operationalStatus';
import { OperationalStatus } from '../plugins/frontend/src/OperationalStatus';
import { translate } from '../plugins/frontend/src/language';
import { settings, runtime } from '../plugins/backend/src/access';

test('0.9.1 tracked request, refresh and display do not turn delivery into approval', async (t) => {
  const f = await ordinaryFixture((fn) => t.after(fn), undefined, false, true);
  const x = f.status.execution;
  const summary = {
    version: 'v1',
    stackUID: f.stack.metadata.uid,
    observedGeneration: 1,
    sequence: x.sequence,
    workflowUID: x.workflowUID,
    evidence: 'Current',
    status: 'Ready',
    reason: 'Verified',
    owner: 'None',
    nextAction: 'None',
    phase: 'Succeeded',
    approval: 'Approved',
    delivery: 'Confirmed',
    review: 'Closed',
    authorization: 'Claimed',
    closure: 'Confirmed',
    effect: 'Verified',
    retry: 'Unknown',
    policy: 'Unknown',
    outputs: 'Unknown',
    comparison: 'Unknown',
    executionData: 'Unknown',
    drift: 'Unknown',
  };
  assert.equal(await runtime(f.c), undefined);
  assert.throws(() =>
    settings.parse([{ ...f.c.scope, deployment: { ...f.c.scope.deployment, version: 'v0.9.0' } }]),
  );
  const missing = await f.read();
  assert.equal(missing.proposal?.source, 'flow');
  assert.equal(missing.items[0].state, 'unknown');
  Object.assign(f.status, { summary });
  const d = await f.read(missing.items[0].handle);
  const data = Reflect.get(d.items[0], 'operational');
  assert.equal(data?.evidence, 'Current');
  assert.equal(data.approval, 'Approved');
  assert.equal(data.delivery, 'Confirmed');
  assert.equal(data.authorization, 'Claimed');
  const markup = renderToStaticMarkup(createElement(OperationalStatus, { data }));
  assert.match(markup, /Plan decision · Approved/);
  assert.match(markup, /Decision delivery · Confirmed/);
  assert(!markup.includes('button') && !JSON.stringify(d).includes('NEVER_DISCLOSE'));
  assert.equal(translate('pt-BR', 'Decision delivery'), 'Entrega da decisão');
  assert(
    !renderToStaticMarkup(createElement(OperationalStatus, { data, old: true })).includes(
      'Approved',
    ),
  );
  for (const patch of [
    { stackUID: 'changed' },
    { sequence: 11 },
    { approval: 'Delivered' },
    { reason: 'secret' },
    { version: 'v2' },
    { extra: 'token' },
    { approval: 'Rejected' },
  ]) {
    Object.assign(f.status, { summary: { ...summary, ...patch } });
    assert.equal((await f.read()).items[0].state, 'unknown');
  }
  const claim = f.status.claim;
  const receipt = x.acceptedApproval;
  Object.assign(x, {
    phase: 'Waiting',
    closure: 'Active',
    finishedAt: undefined,
    result: undefined,
    reason: undefined,
    authorization: undefined,
    grant: undefined,
    approvalState: 'Accepted',
    approvalDeliveredAt: undefined,
  });
  Object.assign(f.status, { claim: undefined });
  Object.assign(f.status.conditions[0], { type: 'ExecutionWaiting', reason: 'Waiting' });
  x.approval.pending = true;
  Object.assign(x.reviewBinding, { state: 'Current', reason: 'Bound' });
  const vote = {
    ...summary,
    status: 'Running',
    owner: 'Workflow',
    nextAction: 'Wait',
    reason: 'Waiting',
    phase: 'Waiting',
    closure: 'Active',
    effect: 'Unknown',
    delivery: 'Pending',
    authorization: 'NotRequested',
  };
  Object.assign(f.status, { summary: vote });
  const accepted = Reflect.get((await f.read()).items[0], 'operational');
  assert.equal(accepted.approval, 'Approved');
  assert.equal(accepted.delivery, 'Pending');
  Object.assign(x, { approvalState: 'Pending', acceptedApproval: undefined });
  Object.assign(vote, {
    status: 'Awaiting approval',
    approval: 'Pending',
    review: 'Current',
    delivery: 'NotApplicable',
    owner: 'Reviewer',
    nextAction: 'Review plan',
  });
  const pending = Reflect.get((await f.read()).items[0], 'operational');
  assert.equal(pending.approval, 'Pending');
  assert.equal(pending.delivery, 'NotApplicable');
  Object.assign(x, { acceptedApproval: receipt, approvalState: 'Accepted' });
  Object.assign(f.status, { claim, summary });
  Object.assign(f.status, { claim: undefined });
  Object.assign(x, {
    phase: 'Pending',
    approval: undefined,
    acceptedApproval: undefined,
    approvalExpected: undefined,
    approvalState: undefined,
  });
  Object.assign(f.status.conditions[0], { type: 'ReconcilePending', reason: 'RetryScheduled' });
  const retry = {
    ...summary,
    status: 'Queued',
    approval: 'NotApplicable',
    delivery: 'NotApplicable',
    phase: 'Pending',
    closure: 'Active',
    effect: 'Unknown',
    review: 'NotApplicable',
    authorization: 'NotRequested',
    reason: 'RetryScheduled',
    retry: 'Scheduled',
    owner: 'Controller',
    nextAction: 'Wait',
  };
  Object.assign(f.status, { summary: retry });
  const retryView = operationalStatus(f.stack);
  assert.equal(Reflect.get(retryView, 'retry'), 'Scheduled');
  const retryMarkup = renderToStaticMarkup(createElement(OperationalStatus, { data: retryView }));
  assert.match(retryMarkup, /Retry · Scheduled/);
  assert(!retryMarkup.includes('button'));
  Object.assign(retry, { retry: 'Available' });
  assert.equal(operationalStatus(f.stack).evidence, 'Unknown');
  Object.assign(f.status, { summary });
  f.status.observedGeneration = 2;
  assert.equal(operationalStatus(f.stack).evidence, 'Stale');
  assert.equal((await f.read()).proposal?.source, 'flow');
});

test('condition-only current evidence is not execution evidence', async (t) => {
  const f = await ordinaryFixture((fn) => t.after(fn), undefined, false, true);
  const raw = structuredClone(f.stack);
  const status = raw.status as unknown as Record<string, unknown>;
  delete status.execution;
  delete status.claim;
  const summary = {
    version: 'v1',
    stackUID: raw.metadata.uid,
    observedGeneration: 1,
    evidence: 'Current',
    status: 'Waiting for dependencies',
    reason: 'DependencyBlocked',
    owner: 'Operator',
    nextAction: 'Check dependency',
    phase: 'Unknown',
    approval: 'NotApplicable',
    delivery: 'NotApplicable',
    review: 'Unknown',
    authorization: 'Unknown',
    closure: 'Unknown',
    effect: 'Unknown',
    retry: 'Unknown',
    policy: 'Unknown',
    outputs: 'Unknown',
    comparison: 'Unknown',
    executionData: 'Unknown',
    drift: 'Unknown',
  };
  Object.assign(status, {
    summary,
    conditions: [
      {
        type: 'ReconcileBlocked',
        reason: 'DependencyBlocked',
        status: 'True',
        observedGeneration: 1,
      },
    ],
  });
  assert.equal(Reflect.get(operationalStatus(raw), 'status'), 'Waiting for dependencies');
  Object.assign(summary, { status: 'Suspended', reason: 'Suspended', nextAction: 'None' });
  Object.assign(raw.status.conditions[0], { type: 'ReconcilePending', reason: 'Suspended' });
  assert.equal(Reflect.get(operationalStatus(raw), 'status'), 'Suspended');
  Object.assign(summary, { status: 'Ready', effect: 'Verified' });
  assert.equal(operationalStatus(raw).evidence, 'Unknown');
});
