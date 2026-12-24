// Reusable non-publishing steps for a signed-in, isolated Backstage lab.
// Use the example registry mirrored at approved pins and distinct design/consume sessions.
import assert from 'node:assert/strict';
import type { Page, Request } from 'playwright-core';

export async function inspectCatalog(page: Page, role: 'design' | 'consume') {
  assert.equal(new URL(page.url()).hostname, '127.0.0.1');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const tasks: string[] = [];
  const submitted = (req: Request) => {
    if (req.method() === 'POST') tasks.push(new URL(req.url()).pathname);
  };
  page.on('request', submitted);
  try {
    await page.getByLabel('Search stacks').waitFor();
    await button('Golden Paths').click();
    const q = page.getByLabel('Search offerings');
    await q.fill('linux web server');
    if (role === 'design') {
      await button('Edit linux-web-server@v1').click();
      await button('Preview as squad').click();
    } else {
      await button('Request linux-web-server@v1').click();
      await page.getByText('Request infrastructure', { exact: true }).waitFor();
      assert.equal(await button('New offering').count(), 0);
    }
    await page.getByLabel('Service name').fill('payment-lab');
    await page.getByLabel('shared.hostname', { exact: true }).fill('payment-edge');
    assert.equal(await page.getByLabel('compute.disk_size').count(), 0);
    assert.equal(await page.getByLabel('nginx.server_name').count(), 0);
    if (role === 'design') {
      await button('Simulate manifests').click();
      await page
        .getByText(/kind: IaCStack/)
        .first()
        .waitFor();
      assert.equal(await page.getByText(/kind: IaCStack/).count(), 3);
      assert.equal(await button('Submit for review').count(), 0);
      await button('Close simulation').click();
    }
    await button('Preview files').click();
    await button('Submit for review').waitFor();
    if (role === 'design') {
      await page.getByText(/Compare with blueprints/).click();
      await page.getByText('Changed lines', { exact: true }).waitFor();
      assert.match(await page.locator('body').innerText(), /-version: v1[\s\S]+\+version: v2/);
    } else {
      assert.equal(await page.getByText(/kind: IaCStack/).count(), 3);
    }
    assert(!tasks.some((p) => p.includes('scaffolder/v2/tasks') || p.endsWith('/commands')));
    assert(
      !/ghp_|glpat-|synthetic-canary|eyJhb|Bearer /i.test(await page.locator('body').innerText()),
    );
  } finally {
    page.off('request', submitted);
  }
}
