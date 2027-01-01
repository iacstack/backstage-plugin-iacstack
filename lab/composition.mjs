// Run after the build with CHROME set. Uses only the published example and local renderers.
import { verifyPortal } from './portal-choices.mjs';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { libraries, session, describe } from '../plugins/backend/dist/libraries.js';
import { details, libraryPreview, libraryView, search } from '../plugins/backend/dist/catalog.js';

const read = (p) => readFileSync('examples/golden-path-085/' + p, 'utf8');
const catalogs = libraries.parse(parse(read('app-config.yaml')).iacstack.catalogs);
const actor = (user, mode) =>
  session({ scopes: [], catalogs }, 'user:default/' + user, new Set([mode]), new Set());
const author = actor('designer', 'design');
const a = libraryView(author.libraries[0]);
const repo = async () => ({
  read: async (p) => read(p),
  revision: async () => 'd'.repeat(40),
  resolveRelease: async (repository, release) =>
    catalogs[0].registry.bindings.find((b) => b.repository === repository && b.release === release)
      ?.revision,
});
const { kind, id, version, digest } = catalogs[0].registry.entries.find(
  (e) => e.kind === 'GoldenPath',
);
const reference = await libraryPreview(
  actor('squad', 'consume'),
  {
    mode: 'consume',
    catalog: 'platform',
    service: 'web',
    ref: { kind, id, version, digest },
    values: {},
  },
  repo,
);
if (process.env.CAPTURE) {
  mkdirSync(process.env.CAPTURE, { recursive: true });
  for (const file of reference.files)
    writeFileSync(join(process.env.CAPTURE, file.name + '.yaml'), file.content);
}
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 import {createRoot} from 'react-dom/client';
 import {OfferingCatalog} from './plugins/frontend/dist/OfferingCatalog.js';
 createRoot(document.getElementById('lab')).render(<OfferingCatalog library={${JSON.stringify(describe(author.libraries[0]))}} design call={window.labRead}/>);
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
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1220, height: 980 } });
  page.setDefaultTimeout(6000);
  await page.route('**/*', (r) => r.abort());
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.exposeFunction('labRead', async (path, body) => {
    const url = new URL(path, 'https://example.org/');
    const params = Object.fromEntries(url.searchParams);
    switch (url.pathname) {
      case '/libraries/platform/search':
        return search(a, params);
      case '/libraries/platform/bindings':
        return { bindings: catalogs[0].registry.bindings };
      case '/libraries/platform/details':
        return details(a, params, await repo());
      case '/catalog/simulate':
        return libraryPreview(author, body, repo, true);
      default:
        throw Error('Unexpected route ' + url.pathname);
    }
  });
  await page.setContent(
    '<!doctype html><html lang="en"><body><main class="ia-root"><div class="gp" id="lab"></div></main></body></html>',
  );
  await page.addStyleTag({ path: 'plugins/frontend/src/style.css' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const selectNode = (name) =>
    page
      .locator('.of-graph button')
      .filter({ hasText: name + '@v1' })
      .click();
  const bind = (key) => field('Binding for ' + key);
  await button('New capability').click();
  await page.getByLabel('First sync and drift policy').selectOption('Continuous');
  await field('Output name').fill('private_ip');
  await button('Add output').click();
  await button('Remove output private_ip').waitFor();
  await button('Back to catalog').click();
  await button('New Golden Path').click();
  await field('ID').fill('web-server');
  await field('Title').fill('Web server on EC2');
  await button('Add capabilities').click();
  for (const id of ['vpc', 'ec2', 'nginx']) await button('Select ' + id + '@v1').click();
  await button('Add selected (3)').click();
  await bind('cidr').waitFor();
  assert.equal(await page.locator('option[value^="output:"]').count(), 0);
  await selectNode('ec2');
  assert.equal(await page.locator('option[value^="output:"]').count(), 0);
  assert.match(
    await page
      .locator('.of-binding')
      .filter({ has: bind('subnet_id') })
      .textContent(),
    /direct dependency/,
  );
  await page.getByRole('checkbox', { name: 'vpc', exact: true }).check();
  assert.equal(await bind('subnet_id').locator('option[value^="output:"]').count(), 2);
  assert.equal(await bind('security_group_ids').locator('option[value^="output:"]').count(), 1);
  assert.equal(await bind('instance_type').locator('option[value^="output:"]').count(), 0);
  for (const name of ['vpc_id', 'subnet_id', 'security_group_ids'])
    await bind(name).selectOption('output:vpc.' + name);
  assert(await page.getByRole('checkbox', { name: 'vpc', exact: true }).isDisabled());
  await selectNode('nginx');
  await page.getByRole('checkbox', { name: 'ec2', exact: true }).check();
  assert.equal(await bind('host').locator('option[value="output:vpc.subnet_id"]').count(), 0);
  await bind('host').selectOption('output:ec2.private_ip');
  await bind('host_vars').selectOption('output:ec2.host_vars');
  await bind('listen_port').selectOption('default');
  await selectNode('ec2');
  if (process.env.CAPTURE)
    await page.screenshot({ path: join(process.env.CAPTURE, 'builder.png'), fullPage: true });
  await selectNode('vpc');
  assert(await button('Remove stack').isDisabled());
  assert(await page.getByRole('checkbox', { name: 'nginx', exact: true }).isDisabled());
  await field('Stack name').fill('network');
  await button('Rename').click();
  await selectNode('ec2');
  assert.equal(await bind('subnet_id').inputValue(), 'output:network.subnet_id');
  assert.match(await page.locator('.of-graph').innerText(), /network\.subnet_id → ec2\.subnet_id/);
  await button('Preview as squad').click();
  await field('Instance name').fill('web');
  assert.equal(
    await page.locator('.of-order .gp-fields input,.of-order .gp-fields select').count(),
    2,
  );
  await button('Simulate manifests').click();
  await page.locator('.of-order pre').nth(2).waitFor();
  const specs = (await page.locator('.of-order pre').allTextContents()).map(
    (text) => parse(text).spec,
  );
  assert.equal(specs[1].inputRefs.subnet_id.stack, 'web-network');
  assert.deepEqual(specs[2], parse(reference.files[2].content).spec);
  assert.deepEqual(errors, []);
  console.log(
    'PASS Studio 0.8.5 · typed outputs, direct dependencies, rename, squad form and three manifests',
  );
  await verifyPortal(browser);
} finally {
  await browser.close();
}
