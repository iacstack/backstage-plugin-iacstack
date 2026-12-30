// Public Backstage app APIs with isolated read-only responses and stand-in Scaffolder routes.
// This exercises routing in the development fixture, independently of consumer installation.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  entryPoints: ['lab/navigation-app.tsx'],
  platform: 'browser',
  bundle: true,
  write: false,
  minify: true,
  jsx: 'automatic',
  alias: { stream: 'stream-browserify' },
  inject: ['demo/shims.ts'],
  define: {
    'process.env.NODE_ENV': '"production"',
    'process.env.APP_CONFIG': '"[]"',
    global: 'globalThis',
  },
  outdir: 'dist',
  loader: {
    '.svg': 'dataurl',
    '.png': 'dataurl',
    '.woff': 'dataurl',
    '.woff2': 'dataurl',
    '.ttf': 'dataurl',
  },
});
const js = bundle.outputFiles.find((f) => f.path.endsWith('.js')).contents;
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
try {
  const page = await browser.newPage();
  const origin = 'https://portal.invalid',
    root = origin + '/developer/platform';
  const id = '082515ef-cbdd-443a-ae89-a1c51499a366';
  const row = {
    id,
    owner: 'group:default/web',
    item: 'GoldenPath/web',
    version: 'v1',
    destination: 'sandbox',
    mode: 'kubernetesIntent',
    created: '2026-12-30T12:00:00Z',
    status: 'accepted',
  };
  const errors = [],
    reads = [],
    writes = [];
  let loads = 0;
  page.setDefaultTimeout(25000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => (d.message().includes('legacy guest token') ? d.accept() : d.dismiss()));
  await page.route('**/*', (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      p = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (request.isNavigationRequest()) {
      loads++;
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div id="root"></div><script src="/app.js"></script>',
      });
    }
    if (p === '/app.js')
      return route.fulfill({ contentType: 'application/javascript', body: Buffer.from(js) });
    if (!p.startsWith('/api/iacstack/v1/')) return route.fulfill({ status: 404, json: {} });
    if (request.method() !== 'GET') {
      writes.push(p);
      return route.abort();
    }
    const path = p.slice('/api/iacstack/v1/'.length);
    reads.push(path);
    const json =
      path === 'fleet'
        ? {
            areas: ['myRequests', 'catalog'],
            groups:
              url.searchParams.get('area') === 'catalog'
                ? [
                    {
                      cluster: 'local',
                      namespace: 'sandbox',
                      status: 'Connected',
                      team: 'web',
                      environment: 'test',
                      templates: ['instance'],
                      rows: [],
                      entities: [],
                    },
                  ]
                : [],
          }
        : path === 'requests'
          ? { items: [row], groups: [row.owner], total: 1 }
          : path === 'requests/' + id
            ? { ...row, task: 'task1', items: [] }
            : path === 'requests/' + id + '/timeline'
              ? []
              : path === 'proposals/task1'
                ? { state: 'closed', targets: [] }
                : undefined;
    if (json === undefined) errors.push(path);
    return route.fulfill({ status: json === undefined ? 404 : 200, json: json ?? {} });
  });
  const visit = async (query) => {
    await page.goto(root + query);
    await page
      .getByRole('button', { name: 'Enter', exact: true })
      .or(page.locator('.ia-root'))
      .first()
      .waitFor();
    const enter = page.getByRole('button', { name: 'Enter', exact: true });
    if (await enter.isVisible()) await enter.click();
    await page.locator('.ia-root').waitFor();
  };
  const list = page.getByRole('button', { name: /GoldenPath\/web/ });
  const task = page.locator('.ia-root a[href="/developer/work/runs/task1"]');
  await visit('?lang=en&area=myRequests#entry');
  await list.press('Enter');
  await task.waitFor();
  assert.equal(page.url(), root + '?lang=en&area=myRequests&request=' + id + '#entry');
  await page.goBack();
  await list.waitFor();
  assert.equal(page.url(), root + '?lang=en&area=myRequests#entry');
  await page.goForward();
  await task.waitFor();
  await task.click();
  await page.getByRole('heading', { name: 'Run destination' }).waitFor();
  await page.goBack();
  await task.waitFor();
  await page.getByRole('button', { name: 'Infrastructure Catalog', exact: true }).click();
  await page.getByRole('button', { name: 'Request infrastructure', exact: true }).click();
  await page
    .locator('.ia-root a[href="/developer/work/start/default/iacstack-instance"]')
    .waitFor();
  assert.equal(page.url(), root + '?lang=en&area=catalog#entry');
  assert.equal(loads, 1);
  await visit('?area=myRequests&request=' + id + '&unbound');
  await page.getByText(/Link unavailable/).waitFor();
  assert.equal(await page.locator('.ia-root a[href*="task1"]').count(), 0);
  const before = reads.length;
  await visit('?proposal=task1');
  await page.locator('.ia-proposal').getByText('Closed without merge', { exact: true }).waitFor();
  assert.deepEqual(reads.slice(before), ['proposals/task1']);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS host prefix, remapped routes, back and forward, missing bindings and standalone proposal',
  );
} finally {
  await browser.close();
}
