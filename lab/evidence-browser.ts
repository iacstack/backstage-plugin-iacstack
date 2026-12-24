// Real Backstage entry + local TLS fixture. Never give this server a Kubernetes token.
import { once } from 'node:events';
import { createServer } from 'node:https';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { startLab } from '../demo/lab';
import { settings, connection } from '../plugins/backend/src/access';
import { workflow, stack, pod } from '../tests/evidence-fixture';

export async function startEvidence() {
  const file = (name: string) => join(process.env.IACSTACK_LAB!, name);
  const marker = 'SYNTHETIC_EVIDENCE_CANARY';
  const key = 'SYNTHETIC_TOKEN_CANARY';
  writeFileSync(file('fixture.txt'), key);
  let stage = 'safe',
    started = 0,
    closed = 0;
  const status: number[] = [];
  const tls = createServer(
    { key: readFileSync(file('fixture.key')), cert: readFileSync(file('valid.crt')) },
    (req, res) => {
      const path = req.url!.split('?')[0];
      const send = (data: unknown) => res.end(JSON.stringify(data));
      if (req.headers.authorization !== 'Bearer ' + key) {
        res.statusCode = 401;
        return res.end(marker);
      }
      if (path.endsWith('/selfsubjectreviews'))
        return send({ status: { userInfo: { username: 'portal:operator' } } });
      if (path.endsWith('/iacstacks')) return send({ items: [stack], metadata: {} });
      if (path.endsWith('/iacstacks/agent')) return send(stack);
      if (path.endsWith('/workflows/wf')) return send(workflow);
      if (path.endsWith('/pods')) return send({ items: [pod], metadata: {} });
      if (path.endsWith('/pods/plan-pod')) return send(pod);
      if (path.endsWith('/plan-pod/log') || path.endsWith('/plan/outputs/review')) {
        if (stage === 'safe')
          return res.end('old line\n' + '<b>display literally</b>\n'.repeat(160));
        if (stage === 'secret') return res.end('token=' + marker);
        if (stage === 'active') return res.end('<img src=x onerror="alert(1)">' + marker);
        if (stage === 'denial') {
          res.statusCode = 403;
          return res.end(marker);
        }
        if (stage === 'large') {
          const chunk = 'x'.repeat(16384);
          for (let i = 0; i < 17; i++) res.write(chunk);
          return res.end();
        }
        started++;
        res.once('close', () => closed++);
        res.write('token=' + marker);
        return;
      }
      res.statusCode = 404;
      return res.end(marker);
    },
  );
  tls.listen(0, '127.0.0.1');
  await once(tls, 'listening');
  const addr = tls.address();
  assert.ok(addr && typeof addr === 'object');
  const api = 'https://127.0.0.1:' + addr.port;
  const caFile = file('testca.crt');
  const host = await startLab(
    settings.parse([
      {
        cluster: 'east',
        namespace: 'ops',
        team: 'alpha',
        entities: [],
        environment: 'dev',
        api,
        caFile,
        argo: api,
        argoCaFile: caFile,
        workflowNamespaces: ['ops'],
        artifacts: ['review'],
        publishedLogs: ['published'],
        deployment: { name: 'portal', namespace: 'system', version: 'unsupported' },
        grants: [
          {
            user: 'user:default/operator',
            identity: 'portal:operator',
            tokenFile: file('fixture.txt'),
            actions: ['fleet', 'detail', 'execution', 'logs', 'artifact'],
          },
        ],
      },
    ]),
  );
  const clean = (data: unknown) =>
    assert.ok(!/SYNTHETIC_(TOKEN|EVIDENCE)_CANARY/.test(String(data)), 'Sensitive output');
  return {
    async api(_actor: string, path: string, _body?: unknown, signal?: AbortSignal) {
      try {
        const response = await host.api('operator', path, undefined, signal);
        clean(JSON.stringify(response));
        if (/\/(logs|artifact)\?/.test(path)) status.push(response.status);
        return response;
      } catch (e) {
        if (!signal?.aborted) throw e;
        return { status: 499, data: {} };
      }
    },
    async stop() {
      await host.stop();
      tls.closeAllConnections();
      tls.close();
    },
    async drive(page: Page) {
      const events: string[] = [];
      page.on('console', (msg) => events.push(msg.text()));
      page.on('pageerror', (e) => events.push(e.message));
      const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
      const log = 'Last 160 lines',
        close = 'Close evidence';
      await click('agent');
      await click('Execution');
      await click(log);
      await page.getByText('Log truncated.', { exact: false }).waitFor();
      const pre = page.locator('.ia-root pre');
      assert.equal(await pre.innerText(), '<b>display literally</b>\n'.repeat(160));
      assert.equal(await pre.locator('b').count(), 0);
      await click(close);
      console.log('PASS real UI renders escaped text and truncation message, 160 complete lines');
      for (const [mode, control, code] of [
        ['secret', log, 422],
        ['active', 'review', 422],
        ['denial', log, 403],
        ['large', 'review', 413],
        ['timeout', log, 503],
      ] as const) {
        stage = mode;
        const start = Date.now();
        const response = page.waitForResponse((r) => /\/(logs|artifact)\?/.test(r.url()));
        await click(control);
        const r = await response;
        assert.equal(r.status(), code);
        await pre
          .getByText(
            code === 422
              ? 'Capability unavailable'
              : code === 403
                ? 'Permission denied'
                : code === 413
                  ? 'Evidence exceeds'
                  : 'Service unavailable',
            { exact: false },
          )
          .waitFor();
        clean(await page.content());
        if (mode === 'timeout') assert.ok(Date.now() - start >= 5200 && Date.now() - start < 11000);
        await click(close);
      }
      assert.deepEqual(status, [200, 422, 422, 403, 413, 503]);
      console.log(
        'PASS broker/browser sensitive markers, active content, 403, oversized stream and deadline',
        status,
      );
      stage = 'safe';
      await click(log);
      await page.getByText('Log truncated.', { exact: false }).waitFor();
      await click(close);
      stage = 'cancel';
      await click(log);
      for (let i = 0; i < 60 && started !== 2; i++) await sleep(40);
      assert.equal(started, 2);
      assert.equal(await pre.innerText(), 'Loading…');
      const start = Date.now();
      await click(close);
      for (let i = 0; i < 60 && closed !== 2; i++) await sleep(40);
      assert.equal(closed, 2);
      assert.ok(Date.now() - start < 3000);
      clean(events.join('\n'));
      clean(JSON.stringify(host.audits));
      clean(await page.content());
      const call = connection(api, key, readFileSync(caFile));
      for (const path of [
        '/a/../version',
        '//elsewhere.invalid/path',
        '/a/%2f',
        '/a/%5C',
        '/%2e%2e/x',
        '/x\\y',
      ])
        await assert.rejects(call(path), /InvalidInput/);
      console.log(
        'PASS close cancels in-flight TLS stream, no canaries in UI, responses, console or audit, unsafe paths refused',
      );
    },
  };
}
