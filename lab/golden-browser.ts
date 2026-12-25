import { readFileSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { parse } from 'yaml';
import { mockCredentials } from '@backstage/backend-test-utils';
import { Page } from 'playwright-core';
import assert from 'node:assert/strict';
import { settings, access } from '../plugins/backend/src/access';
import { repository } from '../plugins/backend/src/scm';
import { transport, type File } from './scm-transport';
import { captureDiff } from './review-diff';
import { router } from '../plugins/backend/src/router';
import { trustedActions } from './trusted-actions';

// Only the task queue, IdP and SCM transport are fixtures. Never submit a
// public PR from the lab. Real, read-only Kind identities back both users.
export async function startGolden() {
  const dir = process.env.IACSTACK_LAB!;
  const api = readFileSync(join(dir, 'golden.url'), 'utf8').trim();
  assert.match(api, /^https:\/\/127\.0\.0\.1:\d+$/);
  const sha = 'fb0aeeae07c927a66f3c948d83dcf71e348a285d';
  const provider = process.env.GOLDEN_PROVIDER === 'gitlab' ? 'gitlab' : 'github';
  const owner = 'iacstack',
    name = 'backstage-plugin-iacstack',
    base = 'lab-gitops-v1';
  const net = transport(owner + '/' + name, base, sha, provider);
  const config = parse(readFileSync('examples/golden-config.yaml', 'utf8'));
  Object.assign(config.catalog, {
    owner,
    repository: name,
    branch: base,
    provider,
    host: net.host,
    revision: sha,
  });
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
      deployment: {
        namespace: 'platform',
        name: 'portal',
        version: 'v0.6.0',
        image: readFileSync(join(dir, 'golden.image'), 'utf8').trim(),
      },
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
  let tree: File[] = [];
  const repo = repository(net.config);
  const backend = await trustedActions(scopes, net.config.get('integrations'));
  const template = parse(readFileSync('examples/golden.yaml', 'utf8'));
  const action = backend.registry.get(template.spec.steps[0].action)!;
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
    const id = randomUUID();
    const values = JSON.parse(req.values.payload);
    const other = user === 'designer' ? 'squad' : 'designer';
    const invoke = (actor: string, input = req.values, entityRef = req.templateRef) =>
      action.handler({
        input,
        task: { id },
        templateInfo: { entityRef },
        getInitiatorCredentials: async () => mockCredentials.user('user:default/' + actor),
        createTemporaryDirectory: async () => mkdtempSync(join(dir, 'workspace-')),
        output: (key: string, value: string) => {
          assert.ok(key === 'url' || key === 'expected');
          if (key === 'url') assert.equal(value, net.receipts.at(-1)?.url);
        },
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
    assert.equal(net.receipts.length, user === 'designer' ? 1 : 2);
    const receipt = net.receipts.at(-1)!;
    tree = receipt.files;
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
      'SCM transport simulation',
      provider,
      receipt.head,
      receipt.base,
      tree.map((f) => f.path),
    );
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
      net.stop();
      await backend.stop();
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
        await click(actor === 'designer' ? 'Golden Path Studio' : 'Infrastructure Catalog');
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
      await page.setViewportSize({ width: 1536, height: 1320 });
      await shoot('builder');
      await page.setViewportSize({ width: 1536, height: 985 });
      await page.locator('.gp-layer button').filter({ hasText: 'Network' }).first().click();
      await page.getByRole('checkbox', { name: 'ansible', exact: true }).check();
      await page.getByText('Dependency cycle.', { exact: false }).waitFor();
      assert.equal(await button('Preview files').isEnabled(), false);
      await page.getByRole('checkbox', { name: 'ansible', exact: true }).uncheck();
      await click('Preview files');
      await page.getByText('Review blueprint · 1 file', { exact: true }).waitFor();
      await send();
      assert.equal(tree.length, 1);
      net.files.set(tree[0].path, tree[0].content);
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
      await page.getByText('Review infrastructure request · 4 files').waitFor();
      const shown = await page.locator('.gp-review pre').allTextContents();
      assert.equal(shown.length, 4);
      await send();
      await page.locator('.gp-review').screenshot({ path: join(out, 'manifests.png') });
      const paths = await page.locator('.gp-review summary').allTextContents();
      assert.equal(paths.length, 4);
      for (const [index, path] of paths.entries()) {
        assert.equal(tree.find((f) => f.path === path)?.content, shown[index]);
      }
      if (provider === 'github') await captureDiff(page, dir, out, net.receipts[1]);
      const fleet = await local(actor, 'fleet');
      assert.equal(fleet.data.groups[0].status, 'Connected');
      assert.ok(
        fleet.data.groups[0].rows.every((r: { name: string }) => !r.name.startsWith('orders-')),
      );
      console.log(
        'PASS browser forms, cycle denied, three exposed fields, four byte-identical proposals, no direct stack creation',
      );
    },
  };
}
