import { Page } from 'playwright-core';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startLab } from '../demo/lab';

// Requests can include a check and a run with the same resource name.
export async function expectOriginalFailedRun(page: Page) {
  const original = page.locator('.ia-step').filter({
    has: page.getByText('Run first-run', { exact: true }),
  });
  await original.getByText('Failed', { exact: true }).waitFor();
}

// No mutation endpoint is exposed on the read-only demo server. Only this
// isolated Playwright page forwards the single confirmed command to the host.
export async function retryBrowser(
  page: Page,
  url: string,
  dir: string,
  api: Awaited<ReturnType<typeof startLab>>['api'],
  followup = false,
) {
  const origin = new URL(url).origin;
  const target = followup ? 'retry-followup' : 'retry-ui';
  // A second navigation during the initial guest handshake drops the session.
  if (!followup && page.url() !== url) await page.goto(url);
  await page.getByLabel('Search stacks').fill(target);
  await page.getByRole('button', { name: target, exact: true }).click();
  await page.getByRole('button', { name: 'Requests', exact: true }).click();
  const submit = page.getByRole('button', { name: 'Request retry', exact: true });
  await submit.waitFor();
  const west = (await api('operator', 'fleet')).data.groups.find(
    (g: { cluster: string }) => g.cluster === 'west',
  );
  const row = west.rows.find((r: { name: string }) => r.name === target);
  const base = 'west/day2-operations/' + target + '/' + row.uid + '/';
  const detail = (await api('operator', base + 'status')).data;
  const uid = detail.retry.previous.workflowUID;
  assert.equal(detail.retry.state, 'Eligible');
  await page.screenshot({ path: resolve(dir, 'retry-eligible.png'), fullPage: true });
  let posts = 0;
  await page.route(origin + '/api/iacstack/v1/' + base + 'commands', async (route) => {
    const req = route.request(),
      body = req.postDataJSON();
    assert.equal(req.method(), 'POST');
    assert.equal(req.headers()['x-iacstack-action'], 'confirm');
    assert.equal(body.action, 'retry');
    assert.equal(body.confirmed, true);
    assert.equal(body.previous.workflowUID, uid);
    assert.equal(++posts, 1);
    const result = await api('operator', base + 'commands', body);
    await route.fulfill({ status: result.status, json: result.data });
  });
  let dialogText = '';
  page.once('dialog', async (d) => {
    dialogText = d.message();
    await d.dismiss();
  });
  await submit.click();
  assert.ok(dialogText.includes(uid) && dialogText.includes(target));
  assert.equal(posts, 0);
  page.once('dialog', async (d) => {
    if (d.message() === dialogText) await d.accept();
    else await d.dismiss();
  });
  const response = page.waitForResponse((r) => r.url().endsWith(base + 'commands'));
  await submit.click();
  const sent = await response;
  assert.equal(sent.status(), 200);
  const receipt = await sent.json();
  assert.equal(receipt.name, 'retry-' + detail.retry.previous.workflow);
  assert.equal(posts, 1);
  await page.getByRole('status').filter({ hasText: receipt.name }).first().waitFor();
  console.log('Browser cancel sent zero commands. Confirmed submission', receipt.name, receipt.uid);
  await page.getByText('Reserved execution', { exact: false }).waitFor({ timeout: 65000 });
  await page
    .getByRole('status')
    .filter({ hasText: receipt.uid })
    .getByText('Succeeded', { exact: true })
    .waitFor({ timeout: 180000 });
  await page.screenshot({ path: resolve(dir, 'retry-result.png'), fullPage: true });
  const after = (await api('operator', base + 'status')).data;
  assert.equal(after.attempt.trigger, 'ManualRetry');
  assert.notEqual(after.attempt.uid, uid);
  assert.equal(after.attempt.reason, 'RunSucceeded');
  assert.equal(after.retry.reason, 'NotTechnicalFailure');
  assert.equal(await submit.count(), 0);
  assert.equal(after.retry.record.uid, receipt.uid);
  const original = (await api('operator', base + 'requests')).data.requests.find(
    (r: { name: string }) => r.name === (followup ? 'followup-run' : 'first-run'),
  );
  assert.equal(original.phase, 'Failed');
  assert.equal(original.workflow.uid, uid);
  console.log(
    'Browser retry',
    uid,
    '→',
    after.attempt.uid,
    after.attempt.trigger,
    after.attempt.reason,
    original.name,
    'remains Failed',
  );
}
