import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentGate, eligible, readStack } from '../plugins/backend/src/commands';
import { evidence, history, review, steps } from '../plugins/backend/src/evidence';
import { runtime } from '../plugins/backend/src/access';
import { stack, workflow, planID } from './evidence-fixture';
import { inlineFixture, previewText, reader } from './argo-inline-fixture';

test('native and referenced Argo attempts expose the same published Operations evidence', async () => {
  for (const { s, w } of [inlineFixture(), { s: stack, w: workflow }]) {
    const c = reader(s, [w]);
    const { stack: loaded } = await readStack(c, 'agent');
    const uid = w.metadata.uid;
    const before = structuredClone(w);
    const page = await history(c, loaded);
    assert.equal(page.partial, false);
    assert.equal(page.attempts[0].uid, uid);
    const list = await steps(c, loaded, uid);
    const plan = list.find((row) => row.id === 'plan');
    assert.equal(plan?.logs, true);
    assert.deepEqual(plan?.artifacts, ['review']);
    assert.deepEqual(await evidence(c, loaded, uid, 'plan'), {
      content: 'plan complete\n',
      truncated: false,
    });
    assert.equal((await evidence(c, loaded, uid, 'plan', 'review')).content, previewText);
    assert.deepEqual(w, before);
  }
});

test('inline Review binds the current gate, preview digest and stable receipt', async () => {
  const { s, w } = inlineFixture();
  const c = reader(s, [w]);
  assert.equal(eligible(c, s, await runtime(c), 'review'), true);
  const gate = currentGate(s);
  const checked = await review(c, s, gate);
  assert.equal(checked.verified, true);
  assert.equal(checked.content, previewText);
  assert.equal(checked.planID, planID);
  assert.equal(checked.receipt, (await review(c, s, gate)).receipt);
  assert.match(checked.receipt, /^[0-9a-f]{64}$/);
  const revised = structuredClone(s);
  revised.metadata.resourceVersion = '14';
  assert.notEqual(checked.receipt, (await review(c, revised, currentGate(revised))).receipt);
  await assert.rejects(
    review({ ...c, argo: async () => 'preview updated' }, s, gate),
    /ReviewChanged/,
  );
});

test('retained inline revisions use their own frozen registration and Argo defaults', async () => {
  const { s, w } = inlineFixture();
  const previous = inlineFixture(1, 'previous', 'earlier').w;
  const [run, plan] = previous.spec.templates;
  Object.assign(plan, { metadata: {}, inputs: {}, outputs: {} });
  Object.assign(plan.container!, { name: '', resources: {} });
  Object.assign(run.steps![0][0], { arguments: {} });
  Object.assign(previous.spec, { shutdown: 'Terminate' });
  const c = reader(s, [previous, w]);
  const page = await history(c, s);
  assert.equal(page.partial, false);
  assert.deepEqual(
    page.attempts.map((a) => a.uid),
    ['previous', 'w'],
  );
  assert.equal((await steps(c, s, 'previous')).length, 2);
  assert.equal((await evidence(c, s, 'previous', 'plan')).content, 'plan complete\n');
});

test('incomplete retained data remains partial and a changed definition cannot produce a receipt', async () => {
  const { s, w } = inlineFixture();
  const old = inlineFixture(1, 'old').w;
  old.metadata.annotations['iacstack.io/native-binding'] = '';
  const c = reader(s, [old, w]);
  const page = await history(c, s);
  assert.equal(page.partial, true);
  assert.deepEqual(
    page.attempts.map((a) => a.uid),
    ['w'],
  );
  const edited = structuredClone(w);
  edited.spec.templates[1].container!.image = 'example.invalid/tool:next';
  await assert.rejects(review(reader(s, [edited]), s, currentGate(s)), /Stale/);
  const missing = structuredClone(s);
  delete missing.status.execution!.integration!.registration;
  await assert.rejects(steps(reader(missing, [w]), missing, 'w'));
  const incomplete = structuredClone(w);
  Object.assign(incomplete.status, { nodes: null });
  await assert.rejects(steps(reader(s, [incomplete]), s, 'w'), /Unsupported/);
});

test('OpenTofu ServiceAccount flag is not a token assignment; preserve exact review bytes', async () => {
  const { s, w } = inlineFixture();
  const c = reader(s, [w]);
  const load = (content: string) =>
    evidence({ ...c, argo: async () => content }, s, w.metadata.uid, 'plan', 'review');
  const flag = '      + automount_service_account_token = false';
  const text = 'Plan\n' + flag + '\n';
  assert.equal((await load(text)).content, text);
  for (const unsafe of [
    flag + ' extra',
    flag.replace('false', 'true'),
    flag.replace('false', '"test"'),
    text + 'token = test',
    'token = false',
  ]) {
    await assert.rejects(load(unsafe), /Unsupported/);
  }
});
