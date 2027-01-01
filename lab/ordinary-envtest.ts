// Partial integration only. The isolated shell supplies real I6 wire records.
// This is a test transport. It cannot attest a Deployment or qualify an installation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { setTimeout as pause } from 'node:timers/promises';
import { build } from 'esbuild';
import express from 'express';
import { chromium } from 'playwright-core';
import { parse } from 'yaml';
import { ordinaryOrder } from '../tests/ordinaryFixture';
import { client } from '../plugins/backend/src/access';
import { observeOrdinary } from '../plugins/backend/src/ordinary090';
import { router } from '../plugins/backend/src/router';
import { fingerprint, attribution } from '../plugins/backend/src/flow';
import { sha256 } from '../plugins/backend/src/offering';
import { readPortal } from './ordinary-portal';
import { checkCapture } from './ordinary-return';

const read = (path: string) => readFileSync(path, 'utf8');
const write = (name: string, data: string) =>
  writeFileSync(name, data, { flag: 'wx', mode: 0o600 });
const cleanup: Array<() => Promise<void>> = [];
const output = '/evidence/';
async function trial() {
  assert(process.env.OFFLINE_I6 === '1' && !process.env.KUBECONFIG);
  const caFile = '/tmp/loop.crt',
    key = '/tmp/loop.key',
    tokenFile = '/tmp/fixture.token';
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
  write(tokenFile, 'test-only');
  const pin = JSON.parse(read('/tmp/pin.json'));
  let wire: Record<string, unknown> = {},
    syntheticDeployment = false;
  const calls: string[] = [];
  const api = createServer({ key: read(key), cert: read(caFile) }, async (req, res) => {
    const path = req.url!;
    try {
      assert(req.headers.authorization === 'Bearer test-only');
      const body = [];
      for await (const part of req) body.push(part);
      if (req.method === 'GET' && Object.hasOwn(wire, path)) {
        calls.push(path);
        res.end(JSON.stringify(wire[path]));
      } else if (
        req.method === 'GET' &&
        path === '/apis/apps/v1/namespaces/platform/deployments/controller' &&
        !syntheticDeployment
      ) {
        res.writeHead(404);
        res.end('{}');
      } else {
        assert(
          req.method === 'POST' ||
            path === '/apis/apps/v1/namespaces/platform/deployments/controller',
        );
        res.end(
          JSON.stringify(
            await f.c.call(
              path,
              req.method,
              body.length ? JSON.parse(Buffer.concat(body).toString()) : undefined,
            ),
          ),
        );
      }
    } catch {
      res.writeHead(403);
      res.end('{}');
    }
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  cleanup.push(async () => {
    api.closeAllConnections();
    api.close();
  });
  const f = await ordinaryOrder(
    (fn) => cleanup.push(fn),
    {
      api: 'https://127.0.0.1:' + (api.address() as { port: number }).port,
      caFile,
      tokenFile,
    },
    false,
    pin,
  );
  assert.equal(f.sends(), 1);
  assert.equal(f.path, 'infra/lab/payments/mail.yaml');
  assert.equal(sha256(f.yaml), f.digest);
  assert.deepEqual(f.task.spec.parameters, {
    project: 'platform/infra',
    target: 'main',
    ticket: f.id,
    service: 'mail',
    changes: [{ file: f.path, text: f.yaml }],
  });
  assert.equal(f.row.task, f.task.id);
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
      import {createRoot} from 'react-dom/client';
      import {Portal} from './plugins/frontend/dist/Portal.js';
      import {LabNavigation} from './lab/navigation.tsx';
      const call=async(path,body)=>{if(body)throw Error(); const r=await fetch('/v1/'+path); if(!r.ok)throw Error(); return r.json();};
      createRoot(document.getElementById('root')).render(<LabNavigation><Portal area="myRequests" call={call}/></LabNavigation>);`,
    },
    bundle: true,
    platform: 'browser',
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const app = express();
  const requests: string[] = [];
  app.get('/iacstack', (_req, res) =>
    res
      .type('html')
      .send(
        '<!doctype html><html lang="pt-BR"><head><link rel="stylesheet" href="/app.css"></head><body><p>Ensaio local · identidade, Scaffolder e implantação simulados · sem aceite</p><div id="root"></div><script src="/app.js"></script></body></html>',
      ),
  );
  app.get('/app.css', (_req, res) => res.type('css').send(read('plugins/frontend/dist/style.css')));
  app.get('/app.js', (_req, res) => res.type('js').send(bundle.outputFiles[0].text));
  app.get('/v1/fleet', (_req, res) => res.json({ groups: [], areas: ['myRequests'] }));
  const path = '/v1/requests/' + f.id;
  app.use((req, res, next) => {
    if (
      req.method !== 'GET' ||
      ![path, path + '/timeline', path + '/progress'].includes(req.path)
    ) {
      res.sendStatus(405);
      return;
    }
    requests.push(req.path);
    next();
  });
  app.use(
    router(
      async () => f.login(),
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
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    headless: true,
    args: ['--disable-background-networking'],
  });
  cleanup.push(async () => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block', locale: 'pt-BR' });
  page.setDefaultTimeout(7000);
  const target = { request: f.id, name: f.name };
  const capture = async (name: string, phase: 'receipt' | 'pending') => {
    const data = await readPortal(page, base + '/iacstack', base, target, phase);
    const { identity, item } = checkCapture(data, target, phase);
    assert(
      !/workflowUID|intentHash|claimUID|test-only|approval-|grantID/.test(JSON.stringify(data)),
    );
    await page.screenshot({ path: output + name + '.png', fullPage: true });
    const result = {
      name,
      id: f.id,
      receipt: identity.proposal.at,
      state: item.state,
      attempt: item.attempt,
      decision: item.approval ?? null,
      verified: 0, // readPortal checks the visible 0/1 total for both phases.
      correlated: item.correlated === true,
    };
    console.log(JSON.stringify(result));
    return { identity, result };
  };
  const initial = await capture('receipt', 'receipt');
  write('/tmp/request.yaml', f.yaml);
  write('/tmp/ready', f.digest);
  for (let n = 0; n < 350 && !existsSync('/tmp/observed'); n++) await pause(200);
  assert(existsSync('/tmp/observed'));
  const commit = read('/tmp/revision').trim();
  assert.match(commit, /^[a-f0-9]{40}$/);
  const admitted = JSON.parse(read('/tmp/admitted.json'));
  const source = parse(f.yaml);
  assert.equal(admitted.metadata.name, f.name);
  assert.equal(admitted.metadata.namespace, f.namespace);
  assert.equal(admitted.metadata.annotations['iacstack.io/revision'], commit);
  assert.deepEqual(admitted.spec, {
    ...source.spec,
    suspend: false,
    lifecycle: { ...source.spec.lifecycle, destroy: false },
  });
  const stack = JSON.parse(read('/tmp/stack.json')),
    x = stack.status.execution;
  const wf = JSON.parse(read('/tmp/workflow.json'));
  assert.equal(stack.metadata.uid, admitted.metadata.uid);
  assert.equal(stack.metadata.generation, 1);
  assert.deepEqual(stack.spec, admitted.spec);
  assert.equal(x.intent.revisionAnnotation, commit);
  assert.equal(x.intent.uid, stack.metadata.uid);
  assert.equal(x.workflowUID, wf.metadata.uid);
  assert.equal(x.workflow, wf.metadata.name);
  assert.equal(wf.metadata.labels['iacstack.io/stack-uid'], stack.metadata.uid);
  assert(
    x.trigger === 'GitOps' &&
      x.sequence === 1 &&
      x.phase === 'Pending' &&
      !x.approvalState &&
      !x.acceptedApproval &&
      !x.authorization &&
      !stack.status.claim,
  );
  assert.equal(stack.status.capabilities.integrationHash, f.profile.integrationHash);
  assert.deepEqual(x.integration, f.profile.integration);
  const stackPath = f.c.base + 'iacstacks/' + f.name;
  wire = {
    [stackPath]: stack,
    '/apis/iacstack.io/v1alpha1': JSON.parse(read('/tmp/alpha.json')),
    '/apis/iacstack.io/v1beta1': JSON.parse(read('/tmp/beta.json')),
    '/api/v1/namespaces/platform/configmaps/iacstack-capabilities': JSON.parse(
      read('/tmp/caps.json'),
    ),
  };
  const fact = attribution.parse({
    request: f.id,
    stamp: f.stamp,
    task: f.task.id,
    destination: f.d.id,
    admissions: [
      {
        kind: 'IaCStack',
        name: f.name,
        digest: f.digest,
        namespace: f.namespace,
        cluster: f.cluster,
        uid: admitted.metadata.uid,
        generation: admitted.metadata.generation,
        admittedSpec: fingerprint(admitted.spec),
        ordinary: {
          installation: f.flow.observation,
          source: f.row.source,
          path: f.path,
          revision: commit,
          attempt: {
            workflowUID: x.workflowUID,
            workflow: x.workflow,
            sequence: x.sequence,
            intentHash: x.intentHash,
            intent: fingerprint(x.intent),
          },
        },
      },
    ],
  });
  f.store.config.observations = [fact];
  const absent = await capture('no-deployment', 'receipt');
  assert.deepEqual(initial.identity, absent.identity);
  assert(!calls.includes(stackPath));
  syntheticDeployment = true;
  const direct = await observeOrdinary(
    await client(f.p.access[0]),
    fact.admissions[0],
    f.flow.observation!,
  );
  assert.equal(direct.state, 'pending');
  assert.equal(direct.attempt, 1);
  assert.equal(direct.approval, undefined);
  calls.length = 0;
  const observed = await capture('pending', 'pending');
  assert.deepEqual(initial.identity, observed.identity);
  for (const p of Object.keys(wire)) assert(calls.filter((s) => s === p).length >= 2);
  syntheticDeployment = false;
  calls.length = 0;
  const withdrawn = await capture('withdrawn', 'receipt');
  assert.deepEqual(initial.identity, withdrawn.identity);
  assert(!calls.includes(stackPath));
  assert.equal(f.sends(), 1);
  const journal = await f.store.timeline(f.login(), f.id);
  assert.equal(journal.filter((v) => v.status === 'prCreated').length, 1);
  write(
    output + 'trial.json',
    JSON.stringify(
      {
        classification: 'partial-envtest-synthetic-host',
        d5_13: false,
        dispatches: f.sends(),
        request: f.id,
        commit,
        fileSHA256: f.digest,
        stackUID: stack.metadata.uid,
        workflowUID: x.workflowUID,
        phase: x.phase,
        attempt: x.sequence,
        decision: null,
        claims: 0,
        effects: 0,
        wireHash: fingerprint(wire),
        journal: journal.map(({ seq, status, at }) => ({ seq, status, at })),
        getCount: requests.length,
        states: [initial, absent, observed, withdrawn].map((v) => v.result),
      },
      null,
      2,
    ) + '\n',
  );
}
trial()
  .catch((e) => {
    console.error(
      e.message?.slice(0, 240),
      e.stack
        ?.split('\n')
        .filter((s: string) => s.includes('/plugin/'))
        .slice(0, 8),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const fn of cleanup.reverse()) await fn();
  });
