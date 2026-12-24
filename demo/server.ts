import { build } from 'esbuild';
import express from 'express';
import { startLab } from './lab';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { retryBrowser } from '../lab/retry-browser';
import { startGolden } from '../lab/golden-browser';
import { startUx } from '../lab/ux-browser';
async function main() {
  const app = express();
  const bundle = await build({
    entryPoints: ['demo/app.tsx'],
    bundle: true,
    platform: 'browser',
    alias: { stream: 'stream-browserify' },
    inject: ['demo/shims.ts'],
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
      'process.env.APP_CONFIG': '"[]"',
      global: 'globalThis',
    },
    outdir: 'dist',
    loader: {
      '.svg': 'dataurl',
      '.png': 'dataurl',
      '.woff2': 'dataurl',
      '.woff': 'dataurl',
      '.ttf': 'dataurl',
    },
    logLimit: 6,
  });
  const ux = process.env.UX_LAB === '1';
  const lab =
    process.env.EVIDENCE_LAB === '1'
      ? await (await import('../lab/evidence-browser')).startEvidence()
      : ux
        ? startUx()
        : process.env.GOLDEN_LAB === '1'
          ? await startGolden()
          : await startLab();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw Error('Invalid lab server');
  const host = '127.0.0.1:' + addr.port;
  app.use((req, res, next) => {
    if (req.get('host') !== host || req.get('sec-fetch-site') === 'cross-site') res.sendStatus(403);
    else next();
  });
  for (const file of bundle.outputFiles)
    app.get('/' + file.path.split(/[\\/]/).pop(), (_req, res) =>
      res.type(file.path.endsWith('.css') ? 'css' : 'js').send(Buffer.from(file.contents)),
    );
  const entity = {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'System',
    metadata: { name: 'alpha', namespace: 'default', title: 'Alpha sandbox' },
    spec: { owner: 'group:default/alpha' },
    relations: [],
  };
  app.get('/api/catalog/entities/by-name/system/default/alpha', (_req, res) => res.json(entity));
  app.post('/api/catalog/entities/by-refs', (_req, res) => res.json({ items: [entity] }));
  app.get(['/iacstack', '/catalog/default/system/alpha/infrastructure'], (_req, res) =>
    res
      .type('html')
      .send(
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>IaC Stack · Kind lab</title><link rel="stylesheet" href="/app.css"></head><body style="margin:0"><div id="root"></div><script src="/app.js"></script></body></html>',
      ),
  );
  app.get('/api/iacstack/v1/*', async (req, res) => {
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const { status, data } = await lab.api(
      'drive' in lab ? 'designer' : 'operator',
      req.originalUrl.slice('/api/iacstack/v1/'.length),
      undefined,
      controller.signal,
    );
    if (data?.snapshot) {
      delete data.choices;
      data.canReconcile = false;
      data.canDecide = false;
    }
    res.set('Cache-Control', 'no-store').status(status).json(data);
  });
  const url = 'http://' + host + '/iacstack';
  console.log('Read-only Backstage lab', url);
  if (!process.env.CAPTURE) return;
  const dir = resolve(process.env.CAPTURE);
  mkdirSync(dir, { recursive: true });
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
    try {
      const page = await browser.newPage({
        viewport: { width: 1536, height: 985 },
        ...(ux ? { locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' } : {}),
      });
      page.on('response', (r) => {
        if (!r.ok()) console.log('HTTP', r.status(), new URL(r.url()).pathname);
      });
      page.on('pageerror', (e) => console.log('Browser error', e.message.slice(0, 180)));
      page.on('console', (m) => {
        if (m.type() === 'error') console.log(m.text().slice(0, 160));
      });
      page.setDefaultTimeout(15000);
      await page.route('**/*', (route) =>
        route
          .request()
          .url()
          .startsWith('http://' + host + '/')
          ? route.continue()
          : route.abort(),
      );
      page.once('dialog', (dialog) =>
        dialog.message().includes('legacy guest token') ? dialog.accept() : dialog.dismiss(),
      );
      await page.goto(url);
      await page.getByRole('button', { name: 'Enter', exact: true }).click();
      try {
        if ('drive' in lab) {
          await lab.drive(page, url, dir);
          return;
        }
        if (process.env.RETRY_LAB === '1' && process.env.RETRY_ONLY === '1') {
          await retryBrowser(page, url, dir, lab.api);
          console.log('PASS focused retry UI');
          return;
        }
        if (process.env.RETRY_LAB === '1' && process.env.RETRY_READBACK === '1') {
          await page.setViewportSize({ width: 390, height: 915 });
          await page.getByLabel('Search stacks').fill('retry-ui');
          await page.getByRole('button', { name: 'retry-ui', exact: true }).click();
          await page.getByRole('button', { name: 'Requests', exact: true }).click();
          await page.getByText('NotTechnicalFailure', { exact: false }).waitFor();
          await page.getByText('RunSucceeded', { exact: false }).waitFor();
          await page.getByText('first-run', { exact: true }).waitFor();
          if (await page.getByRole('button', { name: 'Request retry' }).count())
            throw Error('Unexpected retry');
          if (await page.locator('.ia-root').evaluate((el) => el.scrollWidth > el.clientWidth + 1))
            throw Error('Horizontal overflow');
          await page.screenshot({ path: resolve(dir, 'retry-mobile.png'), fullPage: true });
          console.log('Mobile readback after a fresh session passed');
          return;
        }
        if (process.env.RETRY_LAB === '1' && process.env.RETRY_FOLLOWUP === '1') {
          await retryBrowser(page, url, dir, lab.api, true);
          console.log('Focused retry browser checks passed');
          return;
        }
        await page.getByRole('button', { name: 'atlas-network', exact: true }).waitFor();
        await page.screenshot({ path: resolve(dir, 'fleet.png') });
        await page.getByRole('button', { name: 'atlas-network', exact: true }).click();
        await page.getByText('Stack details').waitFor();
        await page.getByRole('button', { name: 'Topology' }).click();
        await page.getByText('Dependency map').waitFor();
        await page.screenshot({ path: resolve(dir, 'topology.png') });
        await page.getByRole('button', { name: 'History', exact: true }).click();
        await page.getByText('Retained executions').waitFor();
        await page.locator('.ia-step button').first().click();
        await page.getByText('Workflow steps').waitFor();
        await page.getByRole('button', { name: 'Last 160 lines' }).first().click();
        await page.getByText('Offline OpenTofu preview', { exact: false }).waitFor();
        await page.screenshot({ path: resolve(dir, 'evidence.png') });
        await page.getByRole('button', { name: 'Fleet', exact: true }).click();
        await page.setViewportSize({ width: 390, height: 920 });
        await page.getByLabel('Search stacks').fill('atlas');
        await page.getByLabel('Search stacks').blur();
        await page.screenshot({ path: resolve(dir, 'mobile.png') });
        await page.setViewportSize({ width: 1536, height: 985 });
        await page.goto('http://' + host + '/catalog/default/system/alpha/infrastructure');
        await page.getByRole('button', { name: 'atlas-network', exact: true }).waitFor();
        if (await page.locator('.ia-health').getByText('west').count())
          throw Error('Wrong catalog scope');
        await page.screenshot({ path: resolve(dir, 'entity.png') });
        if (process.env.RETRY_LAB === '1') await retryBrowser(page, url, dir, lab.api);
        console.log('Browser checks passed');
      } catch (e) {
        console.log((await page.locator('body').innerText()).slice(0, 500));
        await page.screenshot({ path: resolve(dir, 'diagnostic.png') });
        throw e;
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
    await lab.stop();
  }
}
main().catch((e) => {
  console.error(e.message.slice(0, 480));
  process.exit(1);
});
