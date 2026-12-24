import { checkAudit } from './assert-audit';
import { startLab, labConfig } from '../demo/lab';
import { access, client, authorized, retryResource } from '../plugins/backend/src/access';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
async function check() {
  assert.equal(process.env.RETRY_LAB, '1');
  const { api, stop, audits } = await startLab();
  try {
    const groups = (await api('operator', 'fleet')).data.groups;
    const west = groups.find((g: { cluster: string }) => g.cluster === 'west');
    const east = groups.find((g: { cluster: string }) => g.cluster === 'east');
    const path = (name: string) =>
      'west/day2-operations/' +
      name +
      '/' +
      west.rows.find((v: { name: string }) => v.name === name).uid +
      '/';
    const base = path('retry-race');
    const get = async (route: string, user = 'operator') => {
      const res = await api(user, route);
      assert.equal(res.status, 200, res.data.error);
      return res.data;
    };
    const before = await get(base + 'status');
    console.log(
      'Candidate',
      before.retryPreview,
      before.retry?.state,
      before.retry?.reason,
      before.attempt?.uid,
    );
    assert.equal(before.retry.state, 'Eligible');
    assert.equal((await get(path('retry-ui') + 'status')).retry.state, 'Eligible');
    assert.equal((await get(path('local-day2') + 'status')).retry.state, 'Unknown');
    const original = before.retry.previous;
    const retry = {
      action: 'retry',
      previous: original,
      confirmed: true,
      snapshot: before.snapshot,
    };
    const post = (patch = {}, user = 'operator') =>
      api(user, base + 'commands', { ...retry, ...patch });
    const legacy =
      'east/day2-operations/local-day2/' +
      east.rows.find((r: { name: string }) => r.name === 'local-day2').uid +
      '/';
    assert.equal((await get(legacy + 'status')).retry.reason, 'NoRetryInV050');
    assert.equal((await api('operator', legacy + 'commands', retry)).status, 403);
    assert.equal((await get(base + 'status', 'beta')).retry.reason, 'Forbidden');
    assert.equal((await post({}, 'beta')).status, 403);
    assert.equal((await post({}, 'alpha')).status, 403);
    assert.equal((await post({ previous: { ...original, workflowUID: 'replaced' } })).status, 409);
    assert.equal((await post({ overrides: { instance_id: 'local-b' } })).status, 400);
    assert.equal((await post({ confirmed: false })).status, 400);
    const [, a] = access(labConfig(), 'user:default/operator', new Set(['detail', 'retry']));
    const c = await client(a);
    for (const [verb, res] of [
      ['patch', 'iacstacks'],
      ['update', 'iacstacks/status'],
      ['update', retryResource],
      ['create', 'iacstackapprovals'],
    ])
      assert.equal(await authorized(c, verb, res), false);
    console.log('PASS legacy / unknown / RBAC / cross-scope / stale / injection / confirmation');
    const results = await Promise.all([post(), post()]);
    console.log(
      'Concurrent HTTP',
      results.map((r) => r.status),
    );
    assert.ok(results.every((r) => [200, 409].includes(r.status)));
    const ok = results.filter((r) => r.status === 200);
    assert.equal(new Set(ok.map((r) => r.data.uid)).size, 1);
    const { name, uid, binding } = ok[0].data;
    for (const result of ok) checkAudit(audits, result, 'operator', 'retry', 'retry-race');
    assert.equal(name, 'retry-' + original.workflow);
    const route = base + 'retry?' + new URLSearchParams({ name, uid, binding });
    assert.equal((await api('operator', route.replace(uid, 'replaced'))).status, 409);
    assert.equal((await api('beta', route)).status, 403);
    const phases = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const q = await get(route);
      if (!phases.has(q.phase))
        console.log('Request', uid, q.phase, q.reason, q.sequence, q.attempt, q.workflowUID);
      phases.add(q.phase);
      if (q.phase === 'Succeeded') {
        assert.equal(q.reason, 'NoChanges');
        assert.equal(q.previousUID, original.workflowUID);
        assert.equal(q.sequence, original.sequence + 1);
        assert.equal(q.attempt, original.attempt + 1);
        assert.ok(q.workflowUID && q.workflowUID !== q.previousUID);
        const after = await get(base + 'status');
        assert.equal(after.attempt.uid, q.workflowUID);
        assert.equal(after.attempt.trigger, 'ManualRetry');
        assert.equal(after.retry.record.uid, uid);
        assert.equal((await post()).status, 409);
        console.log(
          'PASS one immutable reservation, linked readback, terminal outcome and stale replay',
        );
        return;
      }
      assert.ok(!['Failed', 'Blocked', 'Rejected'].includes(q.phase));
      await sleep(2000);
    }
    throw Error('No terminal result');
  } finally {
    await stop();
  }
}
check().catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(-4));
  process.exit(1);
});
