import { test } from 'node:test';
import assert from 'node:assert/strict';
import { review, evidence } from '../plugins/backend/src/evidence';
import { currentGate } from '../plugins/backend/src/commands';
import { stack, workflow, planID, pod } from './evidence-fixture';
import { Client } from '../plugins/backend/src/access';

const client = {
  grant: {
    user: 'user:default/reviewer',
    targets: [{ name: 'agent', workflow: 'manual', values: { instance_id: ['local-a'] } }],
  },
  scope: { cluster: 'east', workflowNamespaces: ['ops'], artifacts: ['review'] },
  allowed: () => true,
  call: async () => workflow,
  argo: async (path: string) => {
    assert.equal(path, '/artifact-files/ops/workflows/wf/plan/outputs/review');
    return 'No secrets.';
  },
} as unknown as Client;

test('managed review binds published output, exact node, actor, bytes and Workflow UID', async () => {
  const gate = currentGate(stack);
  const a = await review(client, stack, gate);
  assert.equal(a.planID, planID);
  const b = await review({ ...client, argo: async () => 'changed' }, stack, gate);
  assert.notEqual(a.receipt, b.receipt);
  await assert.rejects(review({ ...client, allowed: () => false }, stack, gate), /Forbidden/);
  for (const bad of [
    '<script>alert(1)</script>',
    'authorization: abc',
    'token=foo',
    '-----BEGIN PRIVATE KEY-----',
  ]) {
    await assert.rejects(review({ ...client, argo: async () => bad }, stack, gate), /Unsupported/);
  }
  const replacement = { ...workflow, metadata: { ...workflow.metadata, uid: 'replaced' } };
  let first = true;
  await assert.rejects(
    review(
      {
        ...client,
        call: async () => {
          if (first) {
            first = false;
            return workflow;
          }
          return replacement;
        },
      },
      stack,
      gate,
    ),
    /Stale/,
  );
  await assert.rejects(review({ ...client, call: async () => replacement }, stack, gate), /Stale/);
});

function published(text: string, after = pod, w = workflow): Client {
  return {
    ...client,
    scope: { ...client.scope, publishedLogs: ['published'] },
    call: async (path) => {
      if (path.includes('/workflows/')) return w;
      if (path.includes('/pods?')) return { items: [pod], metadata: {} };
      if (path.endsWith('/plan-pod')) return after;
      assert.match(path, /\/plan-pod\/log\?container=main&tailLines=161&limitBytes=49153$/);
      return text;
    },
    argo: async () => text,
  };
}
const read = (c: Client, name?: string) => evidence(c, stack, 'w', 'plan', name);
test('log limits retain complete lines, explicitly flag truncation and refuse oversized artifacts', async () => {
  const lines = 'line\n'.repeat(160);
  assert.deepEqual(await read(published(lines)), { content: lines, truncated: false });
  assert.deepEqual(await read(published('first\n' + lines)), { content: lines, truncated: true });
  assert.deepEqual(await read(published('safe\n' + 'á'.repeat(24574))), {
    content: 'safe\n',
    truncated: true,
  });
  await assert.rejects(read(published('x'.repeat(256 * 1024 + 1)), 'review'), /EvidenceTooLarge/);
});
test('publication markers reject complete evidence without reflecting synthetic content', async () => {
  for (const marker of [
    'token=',
    '"secret":',
    '<img onerror=',
    '\x1b',
    '\u202e',
    'glpat-',
    'Bearer ',
    'https://demo:pass@example.com/',
    'X-Amz-Signature=',
    '-----BEGIN ',
  ]) {
    for (const file of [undefined, 'review'])
      await assert.rejects(
        read(published(marker + 'SYNTHETIC_CANARY'), file),
        (e) => e instanceof Error && e.message === 'Unsupported',
      );
  }
});
test('scope, node, workflow, artifact ambiguity, pod replacement and owner races fail closed', async () => {
  const c = published('OK');
  await assert.rejects(read({ ...c, scope: { ...c.scope, workflowNamespaces: ['elsewhere'] } }));
  await assert.rejects(read({ ...c, scope: { ...c.scope, publishedLogs: [] } }));
  await assert.rejects(read(c, 'private'));
  await assert.rejects(evidence(c, stack, 'w', 'other', 'review'));
  const replacement = structuredClone(pod);
  replacement.metadata.uid = 'new';
  await assert.rejects(read(published('OK', replacement)), /Stale/);
  const changed = structuredClone(pod);
  changed.metadata.ownerReferences[0].uid = 'other';
  await assert.rejects(read(published('OK', changed)), /Stale/);
  const w = structuredClone(workflow);
  w.status.nodes.plan.outputs.artifacts.push({ name: 'review' });
  await assert.rejects(read(published('OK', pod, w), 'review'), /Stale/);
  w.metadata.namespace = 'other';
  await assert.rejects(read(published('OK', pod, w)), /Stale/);
});
