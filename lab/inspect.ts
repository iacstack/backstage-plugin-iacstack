import { startLab } from '../demo/lab';
import assert from 'node:assert/strict';
async function inspect() {
  const { api, stop } = await startLab();
  try {
    const groups = (await api('reviewer', 'fleet')).data.groups;
    const name = process.env.REVIEW_FOLLOWUP === '1' ? 'lab-review-end' : 'lab-review';
    const row = groups[0].rows.find((x: { name: string }) => x.name === name);
    const base = 'east/day2-operations/' + name + '/' + row.uid + '/';
    const info = await api('reviewer', base + 'status');
    console.log('status', row.state, row.approval, info.data.runtime, info.data.managed);
    const plan = await api('reviewer', base + 'review');
    console.log('review', plan.status, plan.data.error ?? 'private text');
    assert.equal(plan.status, 200);
    assert.equal(plan.data.verified, true);
    assert.match(plan.data.content, /^Plan: 1 to add, 0 to change, 0 to destroy\./);
    assert.deepEqual(plan.data.required, ['chg']);
    assert.equal(plan.data.workflow, info.data.attempt.uid);
    assert.equal((await api('alpha', base + 'review')).status, 403);
    console.log('Verified digest, summary, field and UID. Requester denied. No submission.');
  } finally {
    await stop();
  }
}
inspect().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
