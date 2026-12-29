// Compiled portal, isolated Scaffolder and API responses. No cluster or SCM calls.
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const id = '082515ef-cbdd-443a-ae89-a1c51499a366';
const row = {
  id,
  owner: 'group:default/web',
  item: 'GoldenPath/web',
  version: 'v1',
  destination: 'sandbox',
  mode: 'kubernetesIntent',
  created: new Date().toISOString(),
  status: 'accepted',
};
const code = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
import {createRoot} from 'react-dom/client';
import {Portal} from './plugins/frontend/dist/Portal.js';
import {Review} from './plugins/frontend/dist/GoldenPaths.js';
const area=new URLSearchParams(location.search).get('area');
createRoot(document.getElementById('root')).render(area?<Portal area={area} call={window.api}/>:<Review call={window.api} enabled payload={{mode:'consume',catalog:'platform',ref:{kind:'GoldenPath',id:'web'}}} guided={{controls:'web',outline:()=>null}}/>);
`,
  },
  jsx: 'automatic',
  write: false,
  bundle: true,
  platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  headless: true,
  args: ['--disable-background-networking'],
});
try {
  const page = await browser.newPage({ locale: 'en-US' });
  const errors = [];
  let revoked = false,
    tasks = 0;
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) =>
    r.request().url().startsWith('https://portal.invalid/iacstack')
      ? r.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><html lang="en"><style>' +
            readFileSync('plugins/frontend/dist/style.css', 'utf8') +
            '</style><body><div id="root"></div></body></html>',
        })
      : r.abort(),
  );
  await page.exposeFunction('api', async (path, body) => {
    if (path === 'catalog/preview')
      return {
        delivery: row.mode,
        owner: row.owner,
        confirmation: id,
        destination: 'sandbox',
        files: [{ name: 'web', path: 'web', content: 'kind: IaCStack' }],
        stamp: 'a'.repeat(64),
      };
    if (path === 'golden/task') {
      tasks++;
      assert.equal(body.templateRef, 'template:default/iacstack-intent');
      assert.equal(body.values.confirmation, id);
      return { id: 'task1' };
    }
    if (path === 'fleet?area=myRequests') return { groups: [], areas: ['myRequests'] };
    if (revoked) throw Error('Permission denied.');
    if (path === 'requests/' + id)
      return {
        ...row,
        observedAt: new Date().toISOString(),
        items: [
          { name: 'web', status: 'accepted', approval: 'Pending', state: 'approval', attempt: 1 },
        ],
      };
    if (path === 'requests/' + id + '/timeline')
      return [{ at: row.created, status: 'received', seq: 1 }];
    if (path.startsWith('requests?')) return { total: 1, items: [row], groups: [row.owner] };
    throw Error('unexpected call ' + path);
  });
  const mount = () => page.addScriptTag({ content: code.outputFiles[0].text });
  await page.goto('https://portal.invalid/iacstack');
  await mount();
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Preview files').click();
  page.once('dialog', (d) => (d.message().includes(row.owner) ? d.accept() : d.dismiss()));
  await button('Create intent').click();
  const link = page.getByRole('link', { name: 'My Requests' });
  await link.waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /Git|PR created/);
  await link.click();
  await page.waitForURL('**/iacstack?area=myRequests&request=*');
  await mount();
  await page.getByText(/Awaiting plan approval/).waitFor();
  await page.reload();
  await mount();
  await page.getByText(/Awaiting plan approval/).waitFor();
  for (const locale of ['en', 'pt-BR']) {
    await page.locator('.ia-language select').selectOption(locale);
    for (const theme of ['Light', 'Dark', 'Blue', 'Red']) {
      await page
        .locator('select[aria-label="' + (locale === 'en' ? 'Appearance' : 'Aparência') + '"]')
        .selectOption(theme);
      await page.setViewportSize({ width: 390, height: 850 });
      assert.equal(await page.locator('.ia-root').getAttribute('data-appearance'), theme);
      assert.match(
        await page.locator('article').innerText(),
        locale === 'en' ? /Awaiting plan approval/ : /Aguardando aprovação do plano/,
      );
      assert.doesNotMatch(
        await page.locator('body').innerText(),
        /PR criado|PR created|Git review|Operations/,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
      );
    }
  }
  await page.locator('section.ia-card > button').first().click();
  const item = page.getByRole('button', { name: /GoldenPath/ });
  await item.focus();
  await page.keyboard.press('Enter');
  await page.locator('article').waitFor();
  revoked = true;
  await button('Atualizar').click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('article').count(), 0);
  assert.equal(tasks, 1);
  assert.deepEqual(errors, []);
  console.log(
    'K05/L05 direct confirmation, reopen, EN/PT-BR × four themes, 390px, keyboard and revocation passed',
  );
} finally {
  await browser.close();
}
