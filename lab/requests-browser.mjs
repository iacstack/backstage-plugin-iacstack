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
import {LabNavigation} from './lab/navigation.tsx';
import {Review} from './plugins/frontend/dist/GoldenPaths.js';
const area=new URLSearchParams(location.search).get('area');
const observe=async(path,body)=>{
 const result=await window.api(path,body);
 if(result.failure) throw Object.assign(Error('raw diagnostic must stay hidden'),result.failure);
 return result;
};
createRoot(document.getElementById('root')).render(<LabNavigation>{area?<Portal area={area} call={observe}/>:<Review call={window.api} enabled payload={{mode:'consume',catalog:'platform',ref:{kind:'GoldenPath',id:'web'}}} guided={{controls:'web',outline:()=>null}}/>}</LabNavigation>);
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
    tasks = 0,
    registrations = 0,
    links = 0,
    details = 0,
    single = 0,
    reads = 0;
  let scenario = 'ok',
    state = 'approval',
    old = false;
  const writes = [];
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
  const platform = (file) =>
    JSON.parse(readFileSync('conformance/controller/0.9.0/81e31b0/' + file + '.json', 'utf8'));
  const vector = platform('request');
  let compositionDetail;
  await page.exposeFunction('api', async (path, body) => {
    if (path === 'fleet?area=catalog')
      return {
        groups: [],
        areas: ['catalog'],
        platforms: [{ cluster: 'isolated', namespace: 'payments' }],
      };
    if (path === 'platform/isolated/payments')
      return { ...platform('catalog'), delivery: row.mode };
    if (scenario === 'platform' && path === 'catalog/preview') {
      assert.equal(body.model, 'composition');
      assert.deepEqual(body.templateRef, vector.spec.templateRef);
      assert.deepEqual(body.parameters, vector.spec.parameters);
      assert.equal(body.name, vector.metadata.name);
      return {
        delivery: row.mode,
        owner: row.owner,
        confirmation: id,
        destination: 'isolated/payments',
        specDigest: platform('preview').specDigest,
        templateCommit: 'c'.repeat(40),
        files: [{ name: body.name, path: body.name + '.yaml', content: JSON.stringify(vector) }],
        stamp: 'a'.repeat(64),
      };
    }
    if (compositionDetail && path === 'requests/' + id) return compositionDetail;
    if (scenario === 'platform' && path === 'requests/' + id)
      return {
        ...row,
        status: 'awaitingReadback',
        items: [{ name: vector.metadata.name, state: 'unknown' }],
        composition: {
          phase: 'Failed',
          historyReason: 'attemptsDisabled',
          complete: false,
          specDigest: platform('preview').specDigest,
          children: [
            {
              id: 'database',
              name: 'child',
              phase: 'Failed',
              observedAt: new Date().toISOString(),
              impacts: [{ source: 'network', assessment: 'NotSubscribed' }],
            },
          ],
        },
      };

    if (path === 'catalog/preview')
      return {
        delivery: row.mode,
        owner: row.owner,
        confirmation: id,
        destination: 'sandbox',
        files: [{ name: 'web', path: 'web', content: 'kind: IaCStack' }],
        stamp: 'a'.repeat(64),
      };
    if (path === 'requests') {
      writes.push(path);
      registrations++;
      assert.equal(body.confirmation, id);
      assert.equal(body.stamp, 'a'.repeat(64));
      assert.equal(JSON.parse(body.payload).ref.id, 'web');
      if (scenario === 'flow')
        return { id, state: 'queued', dispatchAllowed: false, dispatchOwner: 'server' };
      if (scenario === 'lostRegistration') throw Error('lost response');
      return { id, state: 'registered', dispatchAllowed: scenario !== 'duplicate' };
    }
    if (path === 'requests/' + id + '/task') {
      writes.push(path);
      assert.deepEqual(body, { task: 'task1' });
      links++;
      if (scenario === 'lostAssociation') throw Error('lost response');
      return { id };
    }
    if (path === 'golden/task') {
      writes.push(path);
      tasks++;
      if (scenario === 'lostTask') throw Error('lost response');
      assert.equal(body.templateRef, 'template:default/iacstack-intent');
      assert.equal(body.values.confirmation, id);
      return { id: 'task1' };
    }
    if (path === 'fleet?area=myRequests') return { groups: [], areas: ['myRequests'] };
    if (path === 'fleet?area=review') {
      const scope = { cluster: 'c', namespace: 'sandbox', team: 'web', environment: 'dev' };
      return {
        groups: [
          {
            ...scope,
            status: 'Connected',
            entities: [],
            rows: ['one', 'two', 'three'].map((name, index) => ({
              ...scope,
              name,
              mode: 'Continuous',
              uid: name,
              drift: 'Unknown',
              state: 'approval',
              detail: true,
              ...(index === 2
                ? {}
                : { requestId: id, squad: 'web-squad', risk: index === 0 ? 'high' : 'low' }),
            })),
          },
        ],
        areas: ['review'],
        observedAt: new Date().toISOString(),
      };
    }
    reads++;
    if (revoked) return { failure: { status: 403 } };
    if (scenario === 'throttled') return { failure: { status: 429, retryAfter: 70000 } };
    if (path === 'requests/' + id || path === 'requests/' + id + '/progress?child=web') {
      if (path.includes('progress?')) single++;
      else details++;
      if (scenario === 'registered') return { ...row, status: 'registered', items: [] };
      if (scenario === 'partial')
        return {
          ...row,
          status: 'partial',
          items: [
            {
              name: 'db',
              handle: 'db',
              status: 'refused',
              state: 'unknown',
              reason: 'clusterDenied',
            },
            {
              name: 'network',
              handle: 'network',
              status: 'accepted',
              state: 'Verified',
              observedAt: new Date().toISOString(),
            },
          ],
        };
      if (scenario === 'merged')
        return {
          ...row,
          mode: 'git',
          status: 'proposed',
          git: 'merged',
          gitObservedAt: new Date().toISOString(),
          items: [
            {
              name: 'web',
              handle: 'web',
              status: 'proposed',
              state: 'unknown',
              reason: 'awaitingSync',
            },
          ],
        };
      return {
        ...row,
        task: 'task1',
        observedAt: new Date().toISOString(),
        items: [
          {
            name: 'web',
            handle: 'web',
            status: 'accepted',
            drift: 'Unknown',
            approval: state === 'approval' ? 'Pending' : 'Approved',
            state,
            attempt: 1,
            observedAt: new Date(Date.now() - (old ? 301000 : 0)).toISOString(),
          },
        ],
      };
    }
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
  await button('Create intent').click();
  const dialog = page.getByRole('dialog', { name: /Create declarative intent in sandbox/ });
  await dialog.getByText(new RegExp(row.owner)).waitFor();
  assert.ok(await button('Cancel').evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Escape');
  assert.ok(await button('Create intent').evaluate((el) => el === document.activeElement));
  assert.equal(registrations, 0);
  await button('Create intent').click();
  await button('Confirm submission').press('Enter');
  await page.locator('a[href="/create/tasks/task1"]').waitFor();
  assert.deepEqual(writes, ['requests', 'golden/task', 'requests/' + id + '/task']);
  const link = page.getByRole('link', { name: 'My Requests' });
  await link.waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /Git|PR created/);
  await link.click();
  await page.waitForURL('**/iacstack?area=myRequests&request=*');
  await mount();
  await page.getByText(/Awaiting plan approval/).waitFor();
  old = true;
  await button('Refresh · web').click();
  await page.locator('article').getByText('Stale', { exact: true }).waitFor();
  assert.equal(single, 1);
  old = false;
  await page.reload();
  await page.clock.install();
  await mount();
  await page.getByText(/Awaiting plan approval/).waitFor();
  const beforePoll = details;
  const hide = async (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await page.clock.fastForward(24000);
  assert.equal(details, beforePoll);
  await hide(false);
  await page.waitForFunction(() => !document.querySelector('.ia-refresh button').disabled);
  assert.equal(details, beforePoll + 1);
  state = 'Verified';
  await page.clock.fastForward(12500);
  await page.locator('article').getByText('Verified', { exact: true }).waitFor();
  await page.clock.fastForward(12500);
  assert.equal(details, beforePoll + 2);
  await page.locator('.ia-drift summary').click();
  await page.getByText('There is no current verified observation.').waitFor();
  state = 'approval';
  await button('Refresh').click();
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
  const deniedReads = reads;
  await page.clock.fastForward(65500);
  assert.equal(reads, deniedReads);
  revoked = false;
  await page.locator('.ia-language select').selectOption('en');
  scenario = 'registered';
  await button('Refresh').click();
  await page.getByText(/Ask the platform team to check the queue/).waitFor();
  assert.equal(await page.locator('article').count(), 0);
  scenario = 'partial';
  await button('Refresh').click();
  await page.getByText(/Cluster access denied/).waitFor();
  assert.match(await page.locator('section.ia-requests').innerText(), /Verified resources · 1\/2/);
  scenario = 'merged';
  await button('Refresh all').click();
  await page.getByText(/Ask the GitOps owner/).waitFor();
  scenario = 'throttled';
  await page.clock.fastForward(12500);
  await page.getByText(/Rate limit reached/).waitFor();
  assert.ok(await button('Refresh').isDisabled());
  const throttledReads = reads;
  await page.clock.fastForward(60000);
  assert.equal(reads, throttledReads);
  scenario = 'registered';
  await page.clock.fastForward(10500);
  await page.getByText(/Ask the platform team to check the queue/).waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /raw diagnostic/);
  await page.goto('https://portal.invalid/iacstack?area=review');
  await mount();
  await page.getByLabel('squad', { exact: true }).selectOption('web-squad');
  assert.equal(await page.locator('tbody tr').count(), 2);
  await page.getByLabel('risk', { exact: true }).selectOption('high');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.locator('.ia-sibling').click();
  assert.equal(await page.locator('tbody tr').count(), 2);
  await button('Reset').click();
  await page.getByLabel('risk', { exact: true }).selectOption('Unknown');
  assert.equal(await page.locator('tbody tr').count(), 1);
  for (const [test, message] of [
    ['duplicate', 'Already registered.'],
    ['lostRegistration', 'Task not confirmed.'],
    ['lostTask', 'Task not confirmed.'],
    ['lostAssociation', 'Link unconfirmed.'],
  ]) {
    scenario = test;
    await page.goto('https://portal.invalid/iacstack');
    await mount();
    await button('Preview files').click();
    await button('Create intent').click();
    await button('Confirm submission').click();
    await page.getByText(message, { exact: false }).waitFor();
    assert.equal(await button('Create intent').count(), 0);
    assert.equal(await link.getAttribute('href'), '?area=myRequests&request=' + id);
  }
  assert.equal(registrations, 5);
  assert.equal(tasks, 3);
  assert.equal(links, 2);
  scenario = 'platform';
  await page.goto('https://portal.invalid/iacstack?area=catalog');
  await mount();
  await page
    .getByRole('combobox', { name: 'Version', exact: true })
    .selectOption(vector.spec.templateRef.digest);
  await page.getByLabel('Composition name').fill(vector.metadata.name);
  for (const [key, value] of Object.entries(vector.spec.parameters))
    await page.getByLabel(key, { exact: true }).selectOption({ label: value });
  await button('Preview files').click();
  await page.getByText('Public schema validation only').waitFor();
  await page.getByText(platform('preview').specDigest).waitFor();
  await button('Create intent').click();
  await page
    .getByRole('dialog')
    .getByText(/payments-db/)
    .first()
    .waitFor();
  await button('Cancel').click();
  assert.equal(registrations, 5);
  await page.goto('https://portal.invalid/iacstack?area=myRequests&request=' + id);
  await mount();
  await page.getByText(/NotSubscribed/).waitFor();
  await page.getByText(/Controller has disabled attempt history/).waitFor();
  await page.getByRole('heading', { name: 'Delivery history', exact: true }).waitFor();
  assert.equal(await page.getByText(/Retained attempts/).count(), 0);
  const beforeDiagnostics = [...writes];
  const parent = {
    ...row,
    item: 'Composition/relational-database',
    items: [{ name: vector.metadata.name, state: 'unknown', status: 'accepted' }],
  };
  const observation = {
    templateCommit: 'c'.repeat(40),
    specDigest: platform('preview').specDigest,
    complete: false,
    phase: 'Unknown',
    partial: true,
    children: [],
  };
  const language = page.locator('.ia-language select');
  for (const [reason, en, pt] of [
    [
      'clusterDenied',
      /Cluster access denied.*platform team/,
      /Acesso ao cluster negado.*equipe de plataforma/,
    ],
    [
      'observationConflict',
      /stale or conflicts.*Refresh.*platform team/,
      /desatualizada ou diverge.*Atualize.*equipe de plataforma/,
    ],
    [
      'unavailable',
      /Observation unavailable.*Refresh.*platform team/,
      /Observação indisponível.*Atualize.*equipe de plataforma/,
    ],
  ]) {
    compositionDetail = { ...parent, reason, composition: { ...observation, reason } };
    await button('Refresh').click();
    await page.getByText(en).waitFor();
    await page.getByText('The parent was accepted. Execution remains unverified.').waitFor();
    await page.getByRole('heading', { name: 'Delivery history', exact: true }).waitFor();
    assert.equal(await page.locator('article').count(), 0);
    const visible = await page.locator('body').innerText();
    assert.equal(await page.getByText(reason, { exact: true }).count(), 0);
    assert.equal(await page.locator('.ia-next-action').count(), 1);
    assert.doesNotMatch(
      visible,
      /ExecutionFailed|Verified|Final status|Confirm submission|Create intent|Last observation/,
    );
    await language.selectOption('pt-BR');
    await page.getByText(pt).waitFor();
    await page.getByText(/O recurso pai foi aceito/).waitFor();
    await language.selectOption('en');
  }
  for (const [value, message, pt] of [
    ['Expired', /Retained attempts have expired/, /As tentativas retidas expiraram/],
    ['Unavailable', /Attempt history is unavailable/, /Histórico de tentativas indisponível/],
    [
      'attemptsDenied',
      /Access to attempt history is denied.*platform team/,
      /Acesso ao histórico de tentativas negado/,
    ],
    [
      'attemptsDisabled',
      /Controller has disabled attempt history/,
      /histórico de tentativas está desativado/,
    ],
  ]) {
    const restricted = value.startsWith('attempts');
    compositionDetail = {
      ...parent,
      items: [{ ...parent.items[0], state: 'Verified' }],
      composition: {
        ...observation,
        complete: true,
        phase: 'Ready',
        partial: false,
        historyReason: restricted ? value : undefined,
        children: [
          {
            id: 'database',
            name: 'child',
            phase: 'Ready',
            attempts: restricted ? undefined : { availability: value, items: [] },
          },
        ],
      },
    };
    await button('Refresh').click();
    await page.getByText(message).waitFor();
    await language.selectOption('pt-BR');
    await page.getByText(pt).waitFor();
    await language.selectOption('en');
    await page.getByRole('heading', { name: 'Delivery history', exact: true }).waitFor();
    assert.doesNotMatch(
      await page.locator('body').innerText(),
      /ExecutionFailed|Execution remains unverified|Cluster access denied/,
    );
  }
  assert.deepEqual(writes, beforeDiagnostics);
  console.log(
    'PASS Composition diagnostics, next actor in EN and PT-BR, history visibility and read-only refresh',
  );
  // The customer route must never issue a second browser task or /task POST.
  scenario = 'flow';
  row.mode = 'git';
  const from = writes.length;
  await page.goto('https://portal.invalid/iacstack');
  await mount();
  await button('Preview files').click();
  await button('Submit for review').click();
  await page.keyboard.press('Escape');
  assert.equal(writes.length, from);
  await button('Submit for review').click();
  await button('Confirm submission').press('Enter');
  await page.getByText('Submitted to Scaffolder.').waitFor();
  assert.deepEqual(writes.slice(from), ['requests']);
  assert.doesNotMatch(await page.locator('body').innerText(), /PR created|MR created/);
  const at = new Date().toISOString();
  const itemState = { name: 'web', status: 'prCreated', state: 'unknown' };
  const proposal = {
    kind: 'PR',
    source: 'flow',
    url: 'https://git.intra.example/platform/infra/pulls/42',
    at,
  };
  compositionDetail = {
    ...row,
    customerFlow: true,
    task: 'host42',
    status: 'prCreated',
    proposal,
    items: [itemState],
  };
  await link.click();
  await page.waitForURL('**/iacstack?area=myRequests&request=*');
  await mount();
  const receipt = page.locator('.ia-proposal-receipt');
  await receipt.getByText('PR created').waitFor();
  assert.equal(
    await receipt.getByRole('link', { name: 'View PR' }).getAttribute('href'),
    proposal.url,
  );
  await page.getByText('No cluster confirmation yet.').waitFor();
  await language.selectOption('pt-BR');
  await receipt.getByText('PR criado').waitFor();
  await receipt.getByRole('link', { name: 'Ver PR' }).waitFor();
  await receipt
    .getByText('Após o merge, acompanhe a criação do recurso em Minhas Solicitações.')
    .waitFor();
  await language.selectOption('en');
  compositionDetail = { ...compositionDetail, proposal: undefined, status: 'flowCompleted' };
  await button('Refresh').click();
  await page.getByText(/Task completed without confirmation/).waitFor();
  assert.equal(await receipt.count(), 0);
  compositionDetail = {
    ...compositionDetail,
    status: 'mrCreated',
    proposal: { kind: 'MR', source: 'recipe', at },
    reviewApproval: 'approved',
    gitObservedAt: at,
    items: [
      { ...itemState, state: 'approval', approval: 'Pending', correlated: true, observedAt: at },
    ],
  };
  await button('Refresh').click();
  await receipt.getByText('MR created').waitFor();
  assert.equal(await receipt.getByRole('link').count(), 0);
  await page.getByText(/Git review approved/).waitFor();
  await page.getByText(/Awaiting plan approval/).waitFor();
  await language.selectOption('pt-BR');
  await receipt.getByText('MR criado').waitFor();
  await language.selectOption('en');
  compositionDetail.items = [{ ...itemState, state: 'Verified', correlated: true, observedAt: at }];
  await button('Refresh').click();
  await page.locator('article').getByText('Verified', { exact: true }).waitFor();
  assert.doesNotMatch(
    await page.locator('body').innerText(),
    /Merged|Synchronization unconfirmed|After the merge/,
  );
  assert.deepEqual(writes.slice(from), ['requests']);
  console.log(
    'PASS owned dispatch, explicit PR and MR receipts, PT-BR and EN, optional link, generic completion, independent Controller',
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS tracked dispatch and recovery, partial receipts, approval filters, refresh, 429, EN/PT-BR × four themes, mobile, keyboard and revocation',
  );
} finally {
  await browser.close();
}
