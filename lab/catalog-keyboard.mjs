// Run after npm run build. Component-level Edge/Chromium exercise without a cluster or SCM writes.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';
import { access, settings } from '../plugins/backend/dist/access.js';
import { details, search } from '../plugins/backend/dist/catalog.js';
import { pathFor, sha256 } from '../plugins/backend/dist/offering.js';

assert(process.env.CHROME, 'Set CHROME to the absolute path of the local browser');
const load = (path) => parse(readFileSync('examples/catalog/' + path, 'utf8'));
const registry = load('registry.yaml');
const model = load('offerings/nginx/v1.yaml');
const files = new Map();
registry.entries = Array.from({ length: 321 }, (_, i) => {
  const id = i === 320 ? 'denied-offering' : 'web-' + String(i).padStart(3, '0');
  const meta = { id, title: id, owner: i === 320 ? 'restricted-owner' : 'platform' };
  const content = stringify({ ...model, ...meta }, { lineWidth: 0 });
  const pin = { ...registry.entries[2], ...meta, digest: sha256(content) };
  files.set(pathFor(pin), content);
  return pin;
});
const user = 'user:default/author';
const scope = {
  cluster: 'local',
  namespace: 'payment-prd',
  team: 'payment',
  environment: 'lab',
  entities: [],
  api: 'https://example.org',
  deployment: { namespace: 'platform', name: 'manager', version: 'v0.6.0' },
  catalog: {
    owner: 'example',
    repository: 'gitops',
    branch: 'main',
    registry,
    module: model.source.repository,
  },
  grants: [
    {
      user,
      identity: 'portal:author',
      tokenFile: 'unused',
      actions: ['fleet', 'design'],
      catalogVersions: registry.entries.slice(0, 320).map((p) => 'Offering/' + p.id + '/v1'),
    },
  ],
};
const [a] = access(settings.parse([scope]), user, new Set(['fleet', 'design']));
const metrics = [];
const reads = [];
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 import {createRoot} from 'react-dom/client';
 import {OfferingCatalog} from './plugins/frontend/dist/OfferingCatalog.js';
 createRoot(document.getElementById('lab')).render(<OfferingCatalog group={{cluster:'local',namespace:'payment-prd'}} design call={window.labRead}/>);
`,
  },
  jsx: 'automatic',
  write: false,
  bundle: true,
  platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME,
  args: ['--disable-background-networking'],
});
try {
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(4500);
  await page.route('**/*', (r) => r.abort());
  await page.exposeFunction('labRead', async (path, body) => {
    assert(!body);
    const url = new URL(path, 'https://example.org/');
    const params = Object.fromEntries(url.searchParams);
    if (url.pathname === '/catalog/local/payment-prd/details') {
      return details(a, params, {
        read: async (p, commit) => {
          assert.equal(commit, 'b'.repeat(40));
          reads.push(p);
          return files.get(p);
        },
      });
    }
    assert.equal(url.pathname, '/catalog/local/payment-prd/search');
    const start = performance.now(),
      result = search(a, params),
      json = JSON.stringify(result);
    metrics.push({
      ms: performance.now() - start,
      bytes: Buffer.byteLength(json),
      items: result.items.length,
    });
    assert(!/denied-offering|restricted-owner|schema|bindings|repository|commit/.test(json));
    return result;
  });
  await page.setContent(
    '<!doctype html><html lang="en"><body><div id="lab" class="ia-root"></div></body></html>',
  );
  await page.addStyleTag({ path: 'plugins/frontend/src/style.css' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
  const go = async (locator, key = 'Tab') => {
    await locator.waitFor();
    for (let i = 0; i < 60; i++) {
      if (await focused(locator)) return;
      await page.keyboard.press(key);
    }
    assert.fail('Keyboard focus unreachable ' + locator);
  };
  const choose = async (name) => {
    await go(button(name));
    await page.keyboard.press('Enter');
  };
  const live = page.locator('[aria-live="polite"]');
  await page.getByText('320 results · Page 1', { exact: true }).waitFor();
  await choose('New Golden Path');
  await choose('Add capabilities');
  await page.getByText('320 results · Page 1 · 0 selected', { exact: true }).waitFor();
  assert.equal(await page.getByRole('article').count(), 12);
  await choose('Select web-000@v1');
  assert.equal(await button('Select web-000@v1').getAttribute('aria-pressed'), 'true');
  await go(button('Next results'), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await page.getByText('320 results · Page 2 · 1 selected', { exact: true }).waitFor();
  assert(await focused(button('Next results')), 'Pagination lost keyboard focus');
  await choose('Select web-012@v1');
  assert.match(await live.innerText(), /2 selected/);
  const q = page.getByLabel('Search capabilities');
  await go(q, 'Shift+Tab');
  await page.keyboard.type('web-319');
  await page.getByText('1 result · Page 1 · 2 selected', { exact: true }).waitFor();
  assert.equal(await button('Next results').getAttribute('aria-disabled'), 'true');
  const pagesBefore = metrics.length;
  await go(button('Next results'));
  await page.keyboard.press('Enter');
  await go(q, 'Shift+Tab');
  assert.equal(metrics.length, pagesBefore);
  assert(await focused(q));
  assert.equal(await page.getByRole('article').count(), 1);
  assert.equal(reads.length, 0);
  await choose('Select web-319@v1');
  assert.match(await live.innerText(), /3 selected/);
  await go(button('Add selected (3)'), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await page.getByText('3 / 12 stacks', { exact: true }).waitFor();
  assert.equal(reads.length, 3);
  await choose('Remove stack');
  await page.getByText('2 / 12 stacks', { exact: true }).waitFor();
  assert(metrics.every((m) => m.bytes < 12288 && m.items <= 12));
  console.log('PASS catalog keyboard and scoped search', metrics);
} finally {
  await browser.close();
}
