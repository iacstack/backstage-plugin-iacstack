import { checkAudit } from './assert-audit';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { startLab } from '../demo/lab';
async function verify() {
  const { api, stop, audits } = await startLab();
  try {
    const read = async (path: string, user = 'operator') => {
      const res = await api(user, path);
      assert.equal(res.status, 200, JSON.stringify(res.data.error));
      return res.data;
    };
    const fleet = await read('fleet');
    console.log(fleet.groups.map((g: any) => [g.cluster, g.status, g.rows?.length]));
    assert.equal(fleet.groups.length, 2);
    const east = fleet.groups.find((g: any) => g.cluster === 'east');
    const row = east.rows.find((r: any) => r.name === 'local-day2');
    const base = 'east/day2-operations/local-day2/' + row.uid + '/';
    assert.equal((await read('fleet', 'alpha')).groups.length, 1);
    assert.equal((await api('beta', base + 'status')).status, 403);
    const before = await read(base + 'status');
    console.log('start', before.row.state, before.runtime, before.slot?.state);
    assert.ok(before.runtime && before.choices && before.canReconcile);
    assert.deepEqual(before.retry, { state: 'Unavailable', reason: 'NoRetryInV050' });
    console.log('v0.5.0 retry unavailable');
    const run = {
      action: 'run',
      key: randomUUID(),
      snapshot: before.snapshot,
      overrides: { instance_id: 'local-a', operation: 'install' },
    };
    assert.equal((await api('reviewer', base + 'commands', run)).status, 403);
    assert.equal(
      (await api('alpha', base + 'commands', { ...run, overrides: { instance_id: 'local-b' } }))
        .status,
      403,
    );
    assert.equal(
      (await api('alpha', base + 'commands', { ...run, snapshot: 'a'.repeat(64) })).status,
      409,
    );
    const submitted = await api('alpha', base + 'commands', run);
    console.log('run', submitted.status, submitted.data.state ?? submitted.data.error);
    assert.equal(submitted.status, 200);
    checkAudit(audits, submitted, 'alpha', 'run', 'local-day2');
    assert.ok(audits.some((e) => e.actor === 'user:default/reviewer' && e.outcome === 'Forbidden'));
    for (let i = 0; i < 90; i++) {
      await sleep(2000);
      const r = (await read(base + 'requests')).requests.find(
        (v: any) => v.uid === submitted.data.uid,
      );
      if (i % 5 === 0) console.log('observed', r?.phase, r?.reason);
      if (['Rejected', 'Blocked', 'Failed', 'Succeeded'].includes(r?.phase)) {
        assert.equal(r.phase, 'Succeeded');
        const status = await read(base + 'status');
        assert.equal(status.row.generation, before.row.generation);
        assert.equal(status.attempt.uid, r.workflow.uid);
        const steps = await read(base + 'steps?workflow=' + r.workflow.uid);
        assert.ok(steps.length);
        assert.ok(
          (await read(base + 'history')).attempts.some((a: any) => a.uid === r.workflow.uid),
        );
        console.log(
          'result',
          r.phase,
          r.reason,
          steps.length,
          'steps',
          status.attempt.claim ? 'claim observed' : 'no current claim',
        );
        const { sequence, uid, version } = status.slot;
        const command = {
          snapshot: status.snapshot,
          action: 'reconcile',
          slot: { sequence, uid, version },
        };
        const results = await Promise.all([
          api('operator', base + 'commands', command),
          api('operator', base + 'commands', command),
        ]);
        assert.deepEqual(results.map((v) => v.status).sort(), [200, 409]);
        checkAudit(
          audits,
          results.find((r) => r.status === 200)!,
          'operator',
          'reconcile',
          'local-day2',
        );
        for (let j = 0; j < 90; j++) {
          await sleep(2000);
          const current = await read(base + 'status');
          if (
            current.slot.state === 'Accepted' &&
            current.slot.sequence === sequence + 1 &&
            current.attempt.finished &&
            current.attempt.name === current.slot.last.workflow
          ) {
            console.log('reconcile', current.slot.state, current.attempt.result);
            assert.equal(current.attempt.result, 'Ready');
            assert.equal(current.attempt.reason, 'NoChanges');
            return;
          }
        }
        throw Error('No confirmed reconcile result');
      }
    }
    throw Error('Run unfinished');
  } finally {
    await stop();
  }
}
verify().catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(1, 4));
  process.exit(1);
});
