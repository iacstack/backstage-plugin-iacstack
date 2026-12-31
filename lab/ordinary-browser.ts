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
import { readPortal } from './ordinary-portal';
import { compareReturn } from './ordinary-return';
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
    const app = express();
    const requests: string[] = [];
    app.use((req, res, next) => {
      if (req.path.startsWith('/v1/')) {
        requests.push(req.method + ' ' + req.path);
        if (req.method !== 'GET') {
          res.sendStatus(405);
          return;
        }
      }
      next();
    });
    let html = '';
    app.get('/iacstack', (_req, res) => res.type('html').send(html));
    app.get('/v1/fleet', (_req, res) => res.json({ groups: [], areas: ['myRequests'] }));
    app.use(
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
    async function get(path: string, expected = 200) {
      assert(
        path === target ||
          path === target + '/timeline' ||
          path.startsWith(target + '/progress?child='),
      );
      const response = await fetch(base + path);
      assert.equal(response.status, expected);
      assert.match(response.headers.get('cache-control') ?? '', /no-store/);
      const data = await response.json();
      assert(!JSON.stringify(data).includes('NEVER_DISCLOSE'));
      return data;
    }
    f.store.config.observations = [];
    const detail = await get(target),
      single = target + '/progress?child=' + detail.items[0].handle;
    assert.equal(detail.items[0].state, 'unknown');
    assert.equal(detail.proposal.source, 'flow');
    const code = await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: 'tsx',
        contents: `
  import {createRoot} from 'react-dom/client';
  import {Portal} from './plugins/frontend/dist/Portal.js';
  import {LabNavigation} from './lab/navigation.tsx';
  window.api=async(path,body)=>{
    if(body) throw Error();
    const result=await fetch('/v1/'+path);
    if(!result.ok) throw Error();
    const data=await result.json();
    if(JSON.stringify(data).includes('NEVER_DISCLOSE')) throw Error();
    return data;
  };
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
      const entry = 'http://' + origin(server) + '/iacstack';
      const url = entry + '?area=myRequests&request=' + f.id;
      html =
        '<!doctype html><html lang="' +
        lang +
        '"><style>' +
        read('plugins/frontend/dist/style.css') +
        '</style><body><div id="root"></div><script>' +
        code.outputFiles[0].text.replaceAll('</script', '<\\/script') +
        '</script></body></html>';
      const open = async () => {
        await page.goto(url);
      };
      const observe = (phase: Parameters<typeof readPortal>[4]) =>
        readPortal(
          page,
          entry,
          'http://' + origin(server),
          { request: f.id, name: detail.items[0].name },
          phase,
        );
      f.store.config.observations = [];
      const initial = await observe('receipt');
      f.store.config.observations = [f.fact];
      const count = pt ? 'Recursos verificados' : 'Verified resources';
      if (!pt) {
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
        await observe('plan');
        await page.getByText(/An independent reviewer must check the exact plan/).waitFor();
        const pending = Date.now();
        f.stack.status = saved;
        await page.getByText(count + ' · 1/1').waitFor({ timeout: 16000 });
        const poll = Date.now() - pending;
        assert(poll >= 10000 && poll <= 15000);
        console.log('Plan pending to verified, automatic refresh ms', poll);
      }
      const final = await observe('observed');
      const claim = f.fact.admissions[0],
        link = claim.ordinary!;
      const order = {
        request: f.id,
        name: claim.name,
        destination: f.fact.destination,
        stamp: f.fact.stamp,
        task: f.fact.task!,
        digest: claim.digest,
        path: link.path,
        source: link.source,
        commit: link.revision,
        installation: link.installation,
      };
      assert.equal(await compareReturn(f.c, order, f.fact, final, initial), 'receipt-to-observed');
      assert.equal(await compareReturn(f.c, order, f.fact, final), 'snapshot');
      const other = structuredClone(initial);
      (other.detail as typeof detail).id = crypto.randomUUID();
      await assert.rejects(compareReturn(f.c, order, f.fact, final, other));
      await assert.rejects(
        compareReturn(f.c, { ...order, commit: '0'.repeat(40) }, f.fact, final, initial),
      );
      await assert.rejects(
        compareReturn(f.c, order, f.fact, { ...final, progress: initial.progress }, initial),
      );
      await assert.rejects(compareReturn(f.c, order, f.fact, { ...final, timeline: [] }, initial));
      await assert.rejects(
        compareReturn(f.c, { ...order, task: 'other-task' }, f.fact, final, initial),
      );
      const swapped = structuredClone(initial);
      for (const part of [swapped.detail, swapped.progress])
        (part as typeof detail).items[0].handle = 'other-handle';
      await assert.rejects(compareReturn(f.c, order, f.fact, final, swapped));
      const stale = structuredClone(final);
      (stale.progress as typeof detail).items[0].observedAt = new Date(
        Date.now() - 310000,
      ).toISOString();
      await assert.rejects(compareReturn(f.c, order, f.fact, stale, initial));
      await assert.rejects(readPortal(page, 'https://external.invalid', entry, order, 'observed'));
      f.auth.deny = 'iacstacks';
      await observe('revoked');
      await assert.rejects(compareReturn(f.c, order, f.fact, final, initial));
      f.auth.deny = '';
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
      }
      assert.equal(f.login().user, actor);
      console.log(
        JSON.stringify({
          lang,
          route: 'myRequests',
          elapsed,
          receiptToObserved: true,
          verified: [0, 1, 0, 1],
          reopened: true,
          sends: f.sends(),
        }),
      );
      await page.close();
    }
    f.store.config.observations = [f.fact];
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
    assert(
      requests.every(
        (r) =>
          r === 'GET /v1/fleet' ||
          ['', '/timeline', '/progress'].some((suffix) => r === 'GET /v1/' + target + suffix),
      ),
    );
    assert.equal(f.sends(), 1);
    assert(!f.calls.some((r) => r.startsWith('POST') && !r.endsWith('reviews')));
    console.log(
      'PASS simulated D5, two mid-read revocations returned 404, no SCM read, no sync or merge, private no-store, requests',
      requests.length,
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
