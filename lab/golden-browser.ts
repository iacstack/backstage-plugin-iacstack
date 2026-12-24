import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { parse } from 'yaml';
import { mockCredentials } from '@backstage/backend-test-utils';
import { Page } from 'playwright-core';
import assert from 'node:assert/strict';
import { settings, access, Call } from '../plugins/backend/src/access';
import { Failure } from '../plugins/backend/src/contract';
import { router } from '../plugins/backend/src/router';
import { goldenAction } from '../plugins/backend/src/scaffolder';

// Only the task queue, IdP and GitHub transport are fixtures. Never submit a
// public PR from the lab. Real, read-only Kind identities back both users.
export async function startGolden() {
  const dir = process.env.IACSTACK_LAB!;
  const api = readFileSync(join(dir, 'golden.url'), 'utf8').trim();
  assert.match(api, /^https:\/\/127\.0\.0\.1:\d+$/);
  const sha = 'a'.repeat(40);
  const config = parse(readFileSync('examples/golden-config.yaml', 'utf8'));
  config.catalog.revision = 'fb0aeeae07c927a66f3c948d83dcf71e348a285d';
  config.catalog.golden.published[0].commit = sha;
  for (const g of config.grants) g.tokenFile = join(dir, g.user.split('/').pop() + '.token');
  const scopes = settings.parse([
    {
      ...config,
      api,
      caFile: join(dir, 'golden.ca'),
      cluster: 'golden',
      namespace: 'day2-operations',
      team: 'alpha',
      environment: 'sandbox',
      entities: ['system:default/alpha'],
      deployment: { namespace: 'platform', name: 'portal', version: 'v0.5.0' },
    },
  ]);
  const authorized = (user: string) =>
    access(
      scopes,
      'user:default/' + user,
      new Set(['fleet', 'design', 'consume', 'detail', 'topology']),
    );
  const app = express(),
    secret = randomUUID();
  let published = '',
    proposals = 0;
  type File = { path: string; content: string };
  let tree: File[] = [];
  const seen = new Set<string>();
  const github: Call = async (path, method = 'GET', body) => {
    const root = '/repos/example/platform-gitops';
    assert.ok(path.startsWith(root));
    if (method === 'GET') {
      if (path === root + '/git/ref/heads/main') return { object: { sha } };
      if (path === root + '/git/commits/' + sha) return { tree: { sha } };
      if (path === root + '/contents/blueprints/commerce/v1.yaml?ref=' + sha && published)
        return {
          type: 'file',
          path: 'blueprints/commerce/v1.yaml',
          encoding: 'base64',
          content: Buffer.from(published).toString('base64'),
        };
      if (seen.has(path)) return { object: { sha } };
      throw new Failure(404, 'NotFound');
    }
    assert.equal(method, 'POST');
    if (path === root + '/git/trees') tree = (body as { tree: File[] }).tree;
    else if (path === root + '/git/commits') assert.ok(tree.length);
    else if (path === root + '/git/refs')
      seen.add(root + '/git/ref/' + (body as { ref: string }).ref.slice(5));
    else if (path === root + '/pulls') {
      assert.equal((body as { base: string }).base, 'main');
      proposals++;
      for (const f of tree) {
        assert.match(
          f.path,
          /^(blueprints\/commerce\/v1|infra\/golden\/day2-operations\/orders-(network|ec2|rds|ansible))\.yaml$/,
        );
        const file = join(dir, 'proposal', f.path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, f.content);
      }
      console.log(
        'SCM fixture proposal',
        proposals,
        tree.map((f) => f.path),
      );
      return { number: proposals };
    } else throw Error('Unexpected SCM endpoint');
    return { sha };
  };
  const repo = async () => github;
  app.use((req, res, next) => {
    if (req.header('x-test') === secret) next();
    else res.sendStatus(403);
  });
  app.use(
    router(async (req) => {
      const user = req.header('x-user')!;
      return { user, access: authorized(user) };
    }, repo),
  );
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const address = http.address();
  assert.ok(address && typeof address === 'object');
  async function local(user: string, path: string, body?: unknown) {
    const r = await fetch('http://127.0.0.1:' + address.port + '/v1/' + path, {
      headers: {
        'x-test': secret,
        'x-user': user,
        'X-Iacstack-Action': 'confirm',
        'Content-Type': 'application/json',
      },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: await r.json() };
  }
  async function task(
    user: string,
    req: { values: { payload: string; stamp: string }; templateRef: string },
  ) {
    const action = goldenAction(async (credentials) => {
      assert.equal(credentials.principal.type, 'user');
      return authorized(
        (credentials.principal as { userEntityRef: string }).userEntityRef.split('/')[1],
      );
    }, repo);
    const id = randomUUID();
    const values = JSON.parse(req.values.payload);
    const other = user === 'designer' ? 'squad' : 'designer';
    const invoke = (actor: string, input = req.values, entityRef = req.templateRef) =>
      action.handler({
        input,
        task: { id },
        templateInfo: { entityRef },
        getInitiatorCredentials: async () => mockCredentials.user('user:default/' + actor),
        output: () => {},
      } as unknown as Parameters<typeof action.handler>[0]);
    assert.equal((await local(other, 'golden/preview', values)).status, 403);
    await assert.rejects(invoke(other), /unavailable/);
    await assert.rejects(invoke(user, { ...req.values, stamp: '0'.repeat(64) }), /unavailable/);
    await assert.rejects(invoke(user, req.values, 'template:default/untrusted'), /unavailable/);
    if (user === 'squad') {
      assert.equal(
        (
          await local(user, 'golden/preview', {
            ...values,
            values: { ...values.values, 'network.size': 'medium' },
          })
        ).status,
        400,
      );
      assert.equal(
        (await local(user, 'golden/preview', { ...values, namespace: 'other' })).status,
        403,
      );
    }
    await invoke(user);
    await assert.rejects(invoke(user), /unavailable/);
    assert.equal(proposals, user === 'designer' ? 1 : 2);
    console.log(
      'PASS',
      user,
      'role separation, wrong stamp, template binding, duplicate protection',
    );
    return { id };
  }
  return {
    api: local,
    stop: async () => {
      http.close();
    },
    drive: async (page: Page, url: string, out: string) => {
      let actor = 'designer';
      const origin = new URL(url).origin;
      await page.route(origin + '/api/iacstack/v1/**', async (route) => {
        const req = route.request();
        const response = await local(
          actor,
          req.url().slice((origin + '/api/iacstack/v1/').length),
          req.method() === 'POST' ? req.postDataJSON() : undefined,
        );
        await route.fulfill({ status: response.status, json: response.data });
      });
      await page.route(origin + '/api/scaffolder/v2/tasks', async (route) => {
        try {
          await route.fulfill({
            status: 201,
            json: await task(actor, route.request().postDataJSON()),
          });
        } catch (e) {
          console.error('Task test failed', (e as Error).message);
          await route.fulfill({ status: 400, json: {} });
        }
      });
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const click = (name: string) => button(name).click();
      const shoot = (name: string) =>
        page.screenshot({ path: join(out, name + '.png'), fullPage: true });
      const open = async () => {
        if (actor === 'squad') await page.goto(url);
        await click('Golden Paths');
      };
      const send = async () => {
        page.once('dialog', (d) =>
          d.message().includes('human review') ? d.accept() : d.dismiss(),
        );
        await click('Submit for review');
        await page.getByText('Submitted to Scaffolder.', { exact: false }).waitFor();
      };
      await open();
      await page.getByLabel('Blueprint name').fill('commerce');
      await click('Network');
      await click('EC2');
      await page.getByRole('checkbox', { name: 'network', exact: true }).check();
      await page.getByLabel('Expose size').check();
      await page.getByLabel('Expose replicas').check();
      await click('RDS');
      await page.getByRole('checkbox', { name: 'network', exact: true }).check();
      await page.getByLabel('Expose backup').check();
      await click('Ansible');
      for (const n of ['ec2', 'rds'])
        await page.getByRole('checkbox', { name: n, exact: true }).check();
      await shoot('builder');
      await page.locator('.gp-layer button').filter({ hasText: 'Network' }).first().click();
      await page.getByRole('checkbox', { name: 'ansible', exact: true }).check();
      await page.getByText('Dependency cycle.', { exact: false }).waitFor();
      assert.equal(await button('Preview files').isEnabled(), false);
      await page.getByRole('checkbox', { name: 'ansible', exact: true }).uncheck();
      await click('Preview files');
      await page.getByText('Review 1 file', { exact: true }).waitFor();
      await send();
      assert.equal(tree.length, 1);
      published = tree[0].content;
      // Simulated platform publication boundary between the two isolated identities.
      actor = 'squad';
      await open();
      assert.equal(await button('Network').count(), 0);
      await click('commerce · v1');
      await page.getByLabel('Service name').fill('orders');
      await page.getByLabel('ec2.size').selectOption({ label: 'medium' });
      await page.getByLabel('ec2.replicas').selectOption({ label: '2' });
      await page.getByLabel('rds.backup').selectOption({ label: 'true' });
      assert.equal(await page.getByLabel('credentials_ref').count(), 0);
      await shoot('catalog');
      await click('Preview files');
      await page.getByText('Review 4 files').waitFor();
      const shown = await page.locator('.gp-review pre').allTextContents();
      assert.equal(shown.length, 4);
      await shoot('manifests');
      await send();
      assert.deepEqual(
        tree.map((f) => f.content),
        shown,
      );
      const fleet = await local(actor, 'fleet');
      assert.equal(fleet.data.groups[0].rows.length, 0);
      console.log(
        'PASS browser forms, cycle denied, three exposed fields, four byte-identical proposals, no direct stack creation',
      );
    },
  };
}
