// Presentation smoke test. No Kubernetes, identity provider or SCM connection.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { expectOriginalFailedRun } from './retry-browser';
import { parse } from 'yaml';
import { access, settings } from '../plugins/backend/src/access';
import { apiVersion, stackSchema, summary } from '../plugins/backend/src/contract';
import {
  goldenInput,
  inspectBlueprint,
  parseBlueprint,
  proposal,
} from '../plugins/backend/src/blueprint';
import { offer, submission } from '../plugins/backend/src/golden';

export function startUx() {
  const config = parse(readFileSync('examples/golden-config.yaml', 'utf8'));
  config.catalog.revision = 'fb0aeeae07c927a66f3c948d83dcf71e348a285d';
  config.catalog.golden.published[0].commit = '17c910e52f32ed37af0fad5686e399441350d3ba';
  const group = {
    cluster: 'golden',
    namespace: 'day2-operations',
    team: 'alpha',
    environment: 'sandbox',
    entities: [],
  };
  const [scope] = settings.parse([
    {
      ...config,
      ...group,
      api: 'https://example.invalid',
      deployment: { namespace: 'platform', name: 'portal', version: 'v0.6.0' },
    },
  ]);
  const definition = parseBlueprint(readFileSync('blueprints/commerce/v1.yaml', 'utf8'));
  const observedAt = '2026-09-08T17:05:38Z';
  const sample = (name: string, mode: string, type: string, reason: string, current = true) => ({
    ...group,
    detail: true,
    ...summary(
      stackSchema.parse({
        apiVersion,
        kind: 'IaCStack',
        metadata: {
          name,
          namespace: group.namespace,
          uid: name,
          resourceVersion: '1',
          generation: 1,
        },
        spec: {
          reconciliation: { mode },
          sourceRef: { repository: 'local', path: name },
          workflowRef: { name: mode === 'OnDemand' ? 'local-day2' : 'offline-preview' },
        },
        status: {
          conditions: [
            { type, reason, status: 'True', observedGeneration: current ? 1 : undefined },
          ],
          lastCheckTime: type === 'Idle' ? undefined : '2026-09-08T17:02:11Z',
        },
      }),
    ),
  });
  const rows = [
    sample('billing-network', 'Continuous', 'Ready', 'NoChanges'),
    sample('billing-rotation', 'OnDemand', 'Idle', 'OnDemandIdle'),
    sample('catalog-database', 'Continuous', 'DriftDetected', 'DriftDetected'),
    sample('catalog-maintenance', 'OnDemand', 'Idle', 'OnDemandIdle', false),
    sample('orders-backup', 'OnDemand', 'Idle', 'OnDemandIdle'),
    sample('orders-ec2', 'Continuous', 'Ready', 'NoChanges'),
    sample('orders-network', 'Continuous', 'Ready', 'NoChanges'),
  ];
  let actor = 'squad';
  return {
    async api(_user: string, path: string) {
      const [a] = access([scope], 'user:default/' + actor, new Set(['fleet', 'design', 'consume']));
      if (path.split('?')[0] === 'fleet')
        return {
          status: 200,
          data: {
            observedAt,
            areas: ['operations', actor === 'squad' ? 'catalog' : 'studio'],
            groups: [{ ...group, status: 'Connected', rows, golden: offer(a) }],
          },
        };
      const run = 'golden/day2-operations/billing-rotation/billing-rotation/';
      if (path === run + 'status')
        return {
          status: 200,
          data: {
            row: rows.find((r) => r.name === 'billing-rotation'),
            runtime: true,
            requests: true,
          },
        };
      if (path === run + 'requests')
        return {
          status: 200,
          data: {
            requests: [
              { uid: 'check-1', kind: 'Check', name: 'first-run', phase: 'Succeeded' },
              { uid: 'run-1', name: 'first-run', phase: 'Failed' },
            ],
          },
        };
      if (path === 'golden/golden/day2-operations?name=commerce&version=v1' && a.allowed('consume'))
        return { status: 200, data: inspectBlueprint(scope, definition) };
      return { status: 404, data: {} };
    },
    async stop() {},
    async drive(page: Page, url: string, dir: string) {
      const origin = new URL(url).origin;
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const review = page.locator('.gp-review');
      const click = (name: string) => button(name).click();
      let calls = 0,
        tasks = 0,
        lastStamp = '';
      await page.route(origin + '/api/iacstack/v1/golden/preview', async (route) => {
        const input = goldenInput.parse(route.request().postDataJSON());
        assert.equal(input.mode, actor === 'squad' ? 'consume' : 'design');
        const data = proposal(scope, input, definition);
        lastStamp = data.stamp;
        calls++;
        await route.fulfill({ json: data });
      });
      await page.route(origin + '/api/scaffolder/v2/tasks', async (route) => {
        const request = route.request().postDataJSON();
        assert.equal(request.templateRef, 'template:default/iacstack-golden');
        const { payload, stamp } = submission.parse({
          payload: JSON.parse(request.values.payload),
          stamp: request.values.stamp,
        });
        assert.equal(stamp, lastStamp);
        assert.equal(stamp, proposal(scope, payload, definition).stamp);
        tasks++;
        await route.fulfill({ status: 201, json: { id: 'local-ux-' + tasks } });
      });
      await page.getByText('Observed Sep 8, 14:05:38', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => navigator.language), 'pt-BR');
      assert.equal(await page.getByText('Sep 8, 14:02:11', { exact: true }).count(), 4);
      const cells = () => page.locator('tbody tr td:nth-child(6) summary').allTextContents();
      assert.deepEqual(await cells(), [
        'Unknown',
        'N/A',
        'Detected',
        'Unknown',
        'N/A',
        'Unknown',
        'Unknown',
      ]);
      const explanation=page.locator('tbody .ia-drift').first();
      const summary=explanation.locator('summary');
      await summary.focus();
      await summary.press('Enter');
      assert.match(await explanation.innerText(),/no current verified observation/);
      await summary.press('Enter');
      assert.equal(await explanation.getAttribute('open'),null);
      await page.screenshot({ path: join(dir, 'fleet.png') });
      const root = page.locator('.ia-root');
      const logo = await page
        .locator('.ia-logo')
        .evaluate((el) => getComputedStyle(el).backgroundImage);
      assert.ok(logo.includes('image/svg+xml'));
      const toggle = async (mode: string) =>
        root.evaluate((el, mode) => {
          el.parentElement!.setAttribute('data-theme-mode', mode);
          return getComputedStyle(el).backgroundColor;
        }, mode);
      const light = await toggle('light');
      assert.notEqual(await toggle('dark'), light);
      await root.screenshot({ path: join(dir, 'fleet-dark.png') });
      await toggle('light');
      const mobile = async () => {
        await page.setViewportSize({ width: 390, height: 915 });
        assert.equal(await root.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
        await page.setViewportSize({ width: 1536, height: 985 });
      };
      await mobile();
      const drift = page.getByLabel('drift', { exact: true });
      for (const [label, count] of [
        ['N/A', 2],
        ['Unknown', 4],
        ['Detected', 1],
      ] as const) {
        await drift.selectOption({ label });
        assert.deepEqual(await cells(), Array(count).fill(label));
      }
      await drift.selectOption('');
      console.log('PASS English local timestamps under pt-BR, drift evidence and fleet filters');
      await page.setViewportSize({ width: 390, height: 915 });
      await click('billing-rotation');
      await click('Requests');
      await page.getByText('Check first-run', { exact: true }).waitFor();
      await expectOriginalFailedRun(page);
      console.log('PASS mobile readback distinguishes failed run from same-name check');
      await page.setViewportSize({ width: 1536, height: 985 });
      await page.goto(url + '?probe=keep#section');
      await click('Infrastructure Catalog');
      await page.waitForURL((u) => u.searchParams.get('area') === 'catalog');
      assert.equal(new URL(page.url()).searchParams.get('probe'), 'keep');
      assert.equal(new URL(page.url()).hash, '#section');
      await page.goBack();
      await page.waitForURL((u) => !u.searchParams.has('area'));
      await page.goForward();
      await page.waitForURL((u) => u.searchParams.get('area') === 'catalog');
      console.log('PASS host navigation, query, fragment and browser history');
      await click('commerce · v1');
      const service = page.getByLabel('Service name');
      await service.fill('orders');
      for (const [field, label] of [
        ['ec2.size', 'medium'],
        ['ec2.replicas', '2'],
        ['rds.backup', 'true'],
      ])
        await page.getByLabel(field).selectOption({ label });
      await page.screenshot({ path: join(dir, 'catalog.png'), fullPage: true });
      await mobile();
      await click('Preview files');
      await review.getByText('Review infrastructure request · 4 files', { exact: true }).waitFor();
      assert.equal(await button('Preview files').count(), 0);
      await service.fill('shipping');
      assert.equal(await review.locator('pre').count(), 0);
      assert.equal(await button('Submit for review').count(), 0);
      await service.fill('orders');
      assert.equal(await button('Submit for review').count(), 0);
      await click('Preview files');
      await button('Regenerate preview').waitFor();
      const response = page.waitForResponse((r) => r.url().endsWith('/golden/preview'));
      await click('Regenerate preview');
      await response;
      assert.equal(calls, 3);
      const paths = await review.locator('summary').allTextContents();
      const files = await review.locator('pre').allTextContents();
      assert.equal(paths.length, 4);
      for (const [i, path] of paths.entries()) {
        assert.equal(files[i], readFileSync(join('examples/golden', path), 'utf8'));
      }
      await review.screenshot({ path: join(dir, 'preview.png') });
      await click('Submit for review');
      await page.getByRole('dialog', { name: /human review/ }).waitFor();
      await page.keyboard.press('Escape');
      assert.ok(await button('Submit for review').evaluate((el) => el === document.activeElement));
      assert.equal(tasks, 0);
      await click('Submit for review');
      await click('Confirm submission');
      await review.getByText('Submitted to Scaffolder.', { exact: false }).waitFor();
      assert.equal(tasks, 1);
      for (const name of ['Preview files', 'Regenerate preview', 'Submit for review'])
        assert.equal(await button(name).count(), 0);
      await review.screenshot({ path: join(dir, 'result.png') });
      console.log(
        'PASS edit and revert invalidation, regeneration, 4 exact YAML files, cancel, digest and simulated acknowledgement',
      );
      actor = 'designer';
      await page.goto(url);
      await click('Golden Path Studio');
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

      await page.screenshot({ path: join(dir, 'builder.png'), fullPage: true });
      await mobile();
      console.log('PASS bundled mark, theme switch, 390px fleet, catalog and four-node DAG');
      await click('Preview files');
      await review.getByText('Review blueprint · 1 file', { exact: true }).waitFor();
      assert.equal(await button('Preview files').count(), 0);
      await review.screenshot({ path: join(dir, 'design.png') });
      console.log('PASS blueprint and infrastructure labels, no automatic publication');
    },
  };
}
