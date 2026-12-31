// Compiled Portal, HTTP router, real journal. Synthetic host and Kubernetes API.
// Run after npm run build. Never points at a user host or a live cluster.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import express from 'express';
import { router } from '../plugins/backend/src/router';
import { ordinaryFixture, actor } from '../tests/ordinaryFixture';

async function main() {
  const dir = mkdtempSync(tmpdir() + '/ordinary-browser-');
  const caFile = dir + '/ca.crt',
    key = dir + '/loop.key',
    tokenFile = dir + '/token';
  const cleanup: Array<() => Promise<void>> = [];
  const read = (file: string) => readFileSync(file, 'utf8');
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        key,
        '-out',
        caFile,
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
      ],
      { stdio: 'ignore' },
    );
    writeFileSync(tokenFile, 'synthetic');
    let revoke = false,
      grant = true;
    const kube = createServer({ cert: read(caFile), key: read(key) }, async (req, res) => {
      const body = [];
      for await (const part of req) body.push(part);
      try {
        assert.equal(req.headers.authorization, 'Bearer synthetic');
        const path = req.url!;
        const out = await f.c.call(
          path,
          req.method,
          body.length ? JSON.parse(Buffer.concat(body).toString()) : undefined,
        );
        if (revoke && path.includes('/iacstacks/')) grant = false;
        res.end(JSON.stringify(out));
      } catch {
        res.writeHead(403);
        res.end('{}');
      }
    });
    kube.listen(0, '127.0.0.1');
    await once(kube, 'listening');
    cleanup.push(async () => {
      kube.closeAllConnections();
      kube.close();
    });
    const origin = (s: typeof kube | ReturnType<ReturnType<typeof express>['listen']>) =>
      '127.0.0.1:' + (s.address() as { port: number }).port;
    const f = await ordinaryFixture((fn) => cleanup.push(fn), {
      api: 'https://' + origin(kube),
      caFile,
      tokenFile,
    });
    const app = express().use(
      router(
        async () => (grant ? f.login() : f.login('user:default/else')),
        f.repo,
        undefined,
        undefined,
        f.store,
        undefined,
        () => f.client,
      ),
    );
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    cleanup.push(async () => {
      server.closeAllConnections();
      server.close();
    });
    const base = 'http://' + origin(server) + '/v1/';
    const target = 'requests/' + f.id;
    const routes: string[] = [];
    async function get(path: string, expected = 200) {
      assert(
        path === target ||
          path === target + '/timeline' ||
          path.startsWith(target + '/progress?child='),
      );
      const response = await fetch(base + path);
      assert.equal(response.status, expected);
      assert.match(response.headers.get('cache-control') ?? '', /no-store/);
      routes.push(path.slice(target.length).split('?')[0] || 'detail');
      const data = await response.json();
      assert(!JSON.stringify(data).includes('NEVER_DISCLOSE'));
      return data;
    }
    const detail = await get(target),
      single = target + '/progress?child=' + detail.items[0].handle;
    assert.equal(detail.items[0].state, 'Verified');
    assert.equal((await get(single)).items[0].state, 'Verified');
    f.auth.who = 'portal:unmapped';
    assert.equal((await get(single)).items[0].reason, 'clusterDenied');
    f.auth.who = 'portal:ana';
    revoke = true;
    for (const path of [target, single]) {
      grant = true;
      const denied = await get(path, 404);
      assert(!JSON.stringify(denied).includes(f.id));
      assert(!JSON.stringify(denied).includes('git.intra.example'));
      assert(!JSON.stringify(denied).includes(detail.items[0].handle));
    }
    revoke = false;
    grant = true;
    const code = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: 'tsx',
        contents: `
  import {createRoot} from 'react-dom/client';
  import {Portal} from './plugins/frontend/dist/Portal.js';
  import {LabNavigation} from './lab/navigation.tsx';
  createRoot(document.getElementById('root')).render(<LabNavigation><Portal area="myRequests" call={window.api}/></LabNavigation>);`,
      },
      bundle: true,
      platform: 'browser',
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const browser = await chromium.launch({
      executablePath: process.env.CHROME,
      headless: true,
      args: ['--disable-background-networking'],
    });
    cleanup.push(async () => browser.close());
    for (const lang of ['en', 'pt-BR']) {
      const pt = lang === 'pt-BR';
      const page = await browser.newPage({
        locale: lang,
        serviceWorkers: 'block',
        viewport: { width: pt ? 420 : 1080, height: 900 },
      });
      page.setDefaultTimeout(6000);
      const url = 'https://portal.invalid/iacstack?area=myRequests&request=' + f.id;
      await page.route('**/*', (r) =>
        r.request().url() === url
          ? r.fulfill({
              contentType: 'text/html',
              body:
                '<!doctype html><html lang="' +
                lang +
                '"><style>' +
                read('plugins/frontend/dist/style.css') +
                '</style><body><div id="root"></div></body></html>',
            })
          : r.abort(),
      );
      await page.exposeFunction('api', async (path: string, body: unknown) => {
        assert(!body);
        if (path === 'fleet?area=myRequests') return { groups: [], areas: ['myRequests'] };
        return get(path);
      });
      const open = async () => {
        await page.goto(url);
        await page.addScriptTag({ content: code.outputFiles[0].text });
      };
      const count = pt ? 'Recursos verificados' : 'Verified resources';
      const receipt = pt
        ? 'Informado pelo fluxo autorizado'
        : 'Reported by the authorized workflow';
      if (pt) await page.clock.install();
      const start = Date.now();
      await open();
      await page.getByText(count + ' · 1/1').waitFor();
      const elapsed = Date.now() - start;
      assert(elapsed < 5000);
      assert((await page.innerText('body')).includes(receipt));
      assert(!(await page.innerText('body')).includes('NEVER_DISCLOSE'));
      if (process.env.CAPTURE)
        await page.screenshot({
          path: process.env.CAPTURE + '/synthetic-' + lang + '.png',
          fullPage: true,
        });
      const button = page.getByRole('button', {
        name: (pt ? 'Atualizar' : 'Refresh') + ' · ' + detail.items[0].name,
        exact: true,
      });
      f.auth.deny = 'iacstacks';
      await button.click();
      await page.getByText(count + ' · 0/1').waitFor();
      assert((await page.innerText('body')).includes(receipt));
      assert(!(await page.innerText('body')).includes('Controller ·'));
      f.auth.deny = '';
      await button.click();
      await page.getByText(count + ' · 1/1').waitFor();
      await open();
      await page.getByText(count + ' · 1/1').waitFor();
      assert.equal(page.url(), url);
      if (pt) {
        await page.clock.fastForward(310000);
        await page.getByText(count + ' · 0/1').waitFor();
        assert((await page.innerText('body')).includes(receipt));
      } else {
        const saved = structuredClone(f.stack.status);
        const x = f.stack.status.execution;
        Object.assign(f.stack.status, {
          claim: undefined,
          conditions: [
            { type: 'ExecutionWaiting', status: 'True', reason: 'Waiting', observedGeneration: 1 },
          ],
        });
        Object.assign(x, {
          phase: 'Waiting',
          closure: 'Active',
          approvalState: 'Pending',
          acceptedApproval: undefined,
          approvalDeliveredAt: undefined,
          reason: undefined,
          finishedAt: undefined,
          result: undefined,
          authorization: undefined,
          grant: undefined,
        });
        x.approval.pending = true;
        Object.assign(x.reviewBinding, { state: 'Current', reason: 'Bound' });
        await button.click();
        await page.getByText(/An independent reviewer must check the exact plan/).waitFor();
        const pending = Date.now();
        f.stack.status = saved;
        await page.getByText(count + ' · 1/1').waitFor({ timeout: 16000 });
        const poll = Date.now() - pending;
        assert(poll >= 10000 && poll <= 15000);
        console.log('Plan pending to verified, automatic refresh ms', poll);
      }
      assert.equal(f.login().user, actor);
      console.log(
        JSON.stringify({
          lang,
          route: 'myRequests',
          elapsed,
          verified: [1, 0, 1],
          reopened: true,
          sends: f.sends(),
        }),
      );
      await page.close();
    }
    assert.equal(f.sends(), 1);
    assert(!f.calls.some((r) => r.startsWith('POST') && !r.endsWith('reviews')));
    console.log(
      'PASS simulated D5, two mid-read revocations returned 404, no SCM read, no sync or merge, private no-store, requests',
      routes.length,
    );
  } finally {
    for (const fn of cleanup.reverse()) await fn();
    rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
