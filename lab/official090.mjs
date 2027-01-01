// Headless loopback host. The identity and Scaffolder task envelope are lab
// substitutes. No HTTP interception of responses or substitution of K8s data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'esbuild';
import express from 'express';
import knex from 'knex';
import { chromium } from 'playwright-core';
import { Local } from '../tests/localSqlite.ts';
import { settings } from '../plugins/backend/dist/access.js';
import { session } from '../plugins/backend/dist/libraries.js';
import { openStore, journalSettings } from '../plugins/backend/dist/requestStore.js';
import { receive } from '../plugins/backend/dist/requests.js';
import { router } from '../plugins/backend/dist/router.js';

const dir = process.argv[2];
assert(!process.env.KUBECONFIG && !process.env.GITHUB_TOKEN && !process.env.GH_TOKEN);
const read = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
const out = (file) => join(dir, 'receipt', file);
const save = (file, data) =>
  writeFileSync(out(file), JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 });
const order = read('order.json');
const scopes = settings.parse([read('scope.json')]);
const scope = scopes[0];
assert.equal(scope.platformLab?.profile, 'lab-090-direct');
const grant = scope.grants[0];
const login = async () =>
  session({ scopes, catalogs: [] }, grant.user, new Set(grant.actions), new Set());
const repo = async () => {
  throw Error('No SCM in a direct lab');
};
const db = knex({
  client: Local,
  connection: { filename: out('journal.db') },
  useNullAsDefault: true,
});
let stage = 'startup',
  browser,
  page,
  server,
  task,
  problem;
const calls = [],
  states = [];
const take = async (file) => page.screenshot({ path: out(file + '.png'), fullPage: true });
const checkpoint = (name) => {
  stage = name;
  console.log(name);
};

try {
  const store = await openStore(
    { getClient: async () => db, migrations: { skip: false } },
    journalSettings.parse({ tenant: 'lab', writesEnabled: true, replayDays: 90 }),
  );
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
      import {createRoot} from 'react-dom/client';
      import {Portal} from './plugins/frontend/dist/Portal.js';
      import {LabNavigation} from './lab/navigation.tsx';
      const call=async(path,body,signal)=>{
        const opts=body?{method:'POST',headers:{'Content-Type':'application/json','X-Iacstack-Action':'confirm'},body:JSON.stringify(body)}:{};
        const response=await fetch('/v1/'+path,{...opts,signal});
        if(!response.ok)throw Error('Unavailable');
        return response.json();
      };
      const area=new URLSearchParams(location.search).get('area');
      createRoot(document.getElementById('root')).render(<LabNavigation><Portal call={call} area={area}/></LabNavigation>);
   `,
    },
    platform: 'browser',
    write: false,
    bundle: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const app = express();
  const readTask = async (id) => {
    assert(task && id === task.id);
    return task;
  };
  app.get('/iacstack', (_req, res) =>
    res
      .type('html')
      .send(
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body><p>Kind · Controller v0.9.0 · fluxo direto · identidade e tarefa de laboratório</p><div id="root"></div><script src="/app.js"></script></body></html>',
      ),
  );
  app.get('/app.js', (_req, res) => res.type('js').send(bundle.outputFiles[0].text));
  app.get('/style.css', (_req, res) =>
    res.type('css').send(readFileSync('plugins/frontend/dist/style.css')),
  );
  app.get('/mark.svg', (_req, res) =>
    res.type('image/svg+xml').send(readFileSync('plugins/frontend/dist/mark.svg')),
  );
  app.use((req, res, next) => {
    if (
      req.method === 'POST' &&
      !/^\/v1\/(catalog\/preview|requests(\/[a-f0-9-]+\/task)?|golden\/task)$/.test(req.path)
    )
      return res.sendStatus(405);
    if (req.method === 'POST' && req.get('origin') !== 'http://' + req.get('host'))
      return res.sendStatus(403);
    res.on('finish', () => calls.push([req.method, req.path, res.statusCode]));
    next();
  });
  app.post('/v1/golden/task', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      assert(!task && req.body.templateRef === 'template:default/iacstack-intent');
      const parameters = req.body.values;
      assert.equal(JSON.parse(parameters.payload).parameters.message, order.message);
      task = {
        id: randomUUID(),
        status: 'processing',
        spec: {
          parameters,
          user: { ref: grant.user },
          templateInfo: { entityRef: req.body.templateRef },
          steps: [{ id: 'propose', action: 'iacstack:intent' }],
        },
      };
      const effect = await receive(
        store,
        login,
        repo,
        { ...parameters, task: task.id, op: 'create' },
        readTask,
      );
      assert(effect.id === parameters.confirmation && !effect.stopped && !effect.replay);
      task.status = 'completed';
      res.json({ id: task.id });
    } catch (e) {
      problem = e;
      res.sendStatus(409);
    }
  });
  app.use(router(login, repo, undefined, undefined, store, (_req, id) => readTask(id)));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.CHROME,
    headless: true,
    args: ['--disable-background-networking'],
  });
  page = await browser.newPage({
    locale: 'pt-BR',
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 860 },
  });
  page.setDefaultTimeout(20000);
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  );
  const button = (name) => page.getByRole('button', { name, exact: true });
  const response = (path) => page.waitForResponse((r) => r.url() === base + '/v1/' + path);
  checkpoint('catalog');
  await page.goto(base + '/iacstack?area=catalog');
  const select = page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: 'single' }) });
  await select.selectOption({ index: 1 });
  await page.getByLabel(/Nome da composição|Composition name/i).fill(order.name);
  await page.getByLabel(/^message/i).fill(order.message);
  checkpoint('preview');
  const [preview] = await Promise.all([
    response('catalog/preview'),
    button(/Revisar arquivos|Preview files/).click(),
  ]);
  const proof = await preview.json();
  assert.equal(proof.specDigest, order.specDigest);
  assert.equal(proof.delivery, 'kubernetesIntent');
  const id = proof.confirmation;
  assert.match(id, /^[a-f0-9-]{36}$/);
  save('id.json', {
    id,
    plugin: read('receipt/preflight.json').plugin,
    specDigest: proof.specDigest,
  });
  await take('preview');
  await button(/Criar intenção|Create intent/).click();
  checkpoint('submit');
  const [registration, delivery, link] = await Promise.all([
    response('requests'),
    response('golden/task'),
    response('requests/' + id + '/task'),
    page
      .getByRole('dialog')
      .getByRole('button', { name: /Confirmar envio|Confirm submission/ })
      .click(),
  ]);
  if (problem) throw problem;
  assert.equal(registration.status(), 201);
  assert.equal((await registration.json()).id, id);
  assert(delivery.ok() && link.ok());
  const { row, nodes } = await store.lookup(await login(), id);
  assert.equal(nodes.length, 1);
  const [node] = nodes;
  assert(node.uid && node.generation === 1 && row.task === task.id);
  const journal = await store.timeline(await login(), id);
  save('receipt.json', {
    id,
    uid: node.uid,
    created: row.created,
    generation: node.generation,
    task: row.task,
    journal,
  });
  await take('receipt');
  checkpoint('my-requests');
  const detail = 'requests/' + id;
  const open = async (action) => {
    const [d, t] = await Promise.all([response(detail), response(detail + '/timeline'), action()]);
    for (const r of [d, t]) {
      assert(r.ok());
      assert.match(r.headers()['cache-control'], /no-store/);
    }
    const data = await d.json();
    assert.equal(data.id, id);
    assert.equal(data.mode, 'kubernetesIntent');
    assert.equal(data.items[0].name, order.name);
    assert.deepEqual(await t.json(), JSON.parse(JSON.stringify(journal)));
    await page.getByText(id, { exact: true }).waitFor();
    return data;
  };
  let view = await open(() => page.locator('a[href*="request=' + id + '"]').click());
  const url = page.url();
  assert.equal(new URL(url).searchParams.get('area'), 'myRequests');
  await take('initial');
  const record = (d) =>
    states.push({
      at: new Date().toISOString(),
      status: d.status,
      phase: d.composition?.phase,
      complete: d.composition?.complete,
      child: d.composition?.children[0]?.phase,
      state: d.items[0].state,
      reason: d.reason,
    });
  record(view);
  checkpoint('observe');
  for (let i = 0; i < 104 && !view.composition?.complete; i++) {
    await sleep(5000);
    view = await open(() => page.reload());
    record(view);
    if (['Failed', 'Blocked'].includes(view.composition?.phase)) break;
  }
  checkpoint('reopen');
  view = await open(() => page.goto(url));
  record(view);
  assert.equal(view.status, 'accepted');
  assert.equal(view.items[0].state, 'Verified');
  const c = view.composition;
  assert(c.complete && !c.partial && c.phase === 'Ready' && c.specDigest === proof.specDigest);
  assert.equal(c.children.length, 1);
  const child = c.children[0].name;
  const card = page.locator('section.ia-requests').filter({ hasText: 'IaCStackComposition' });
  await page.getByRole('heading', { name: 'IaCStackComposition · ' + order.name }).waitFor();
  await page.locator('article h4').filter({ hasText: child }).waitFor();
  assert(/Ready|Prontas|Pronto|Pronta/i.test(await card.last().innerText()));
  await take('ready');
  const latest = await store.lookup(await login(), id);
  assert.equal(latest.nodes[0].uid, node.uid);
  assert.deepEqual(await store.timeline(await login(), id), journal);
  for (const path of ['requests', 'golden/task', 'requests/' + id + '/task'])
    assert.equal(calls.filter(([method, p]) => method === 'POST' && p === '/v1/' + path).length, 1);
  save('result.json', {
    id,
    uid: node.uid,
    child,
    commit: c.templateCommit,
    view,
    journal,
    submissions: 1,
  });
  checkpoint('portal-complete');
} catch (error) {
  if (page) await take('failure').catch(() => {});
  const frames = String((problem ?? error)?.stack)
    .split('\n')
    .filter((x) => x.trim().startsWith('at '))
    .slice(0, 8);
  save('failure.json', {
    stage,
    kind: (problem ?? error)?.name,
    code: (problem ?? error)?.code,
    frames,
  });
  process.exitCode = 1;
} finally {
  save('observations.json', { stage, states, calls });
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  await db.destroy();
}
