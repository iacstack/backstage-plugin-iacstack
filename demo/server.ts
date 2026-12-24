import { build } from 'esbuild';
import express from 'express';
import { startLab } from './lab';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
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
  const lab = await startLab();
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
    const { status, data } = await lab.api(
      'operator',
      req.originalUrl.slice('/api/iacstack/v1/'.length),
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
      const page = await browser.newPage({ viewport: { width: 1536, height: 985 } });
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
  process.exitCode = 1;
});
