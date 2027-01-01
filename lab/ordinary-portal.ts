// Run in the operator's already signed-in, isolated Playwright context.
// Keep bodies in memory. Never read cookies, storage state, headers carrying credentials or plans.
import assert from 'node:assert/strict';
import type { Page, Response, Route } from 'playwright-core';
import { z } from 'zod';
import { checkCapture, type Phase } from './ordinary-return';

function local(value: string) {
  const url = new URL(value);
  assert(
    ['http:', 'https:'].includes(url.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search,
  );
  return url;
}

export async function readPortal(
  page: Page,
  entry: string,
  api: string,
  target: { request: string; name: string },
  phase: Phase,
) {
  const url = local(entry);
  const base = local(api);
  const id = z.uuid().parse(target.request);
  url.search = new URLSearchParams({ area: 'myRequests', request: id }).toString();
  const path = base.href.replace(/\/$/, '') + '/v1/requests/' + id;
  let blocked = false;
  const guard = async (r: Route) => {
    const req = r.request(),
      u = new URL(req.url());
    // Backstage 1.58 reads presentation preferences with a batch POST.
    const preferences =
      req.method() === 'POST' && u.href === base.origin + '/api/user-settings/multiget';
    if (
      ![url.origin, base.origin].includes(u.origin) ||
      (!preferences && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()))
    ) {
      blocked = true;
      return r.abort();
    }
    return r.fallback();
  };
  const wait = (href: string) =>
    page.waitForResponse((r) => r.request().method() === 'GET' && r.url() === href, {
      timeout: 15000,
    });
  const body = async (r: Response): Promise<unknown> => {
    assert(
      r.status() === 200 &&
        !r.fromServiceWorker() &&
        /\bno-store\b/i.test(r.headers()['cache-control'] ?? ''),
    );
    return r.json();
  };
  await page.route('**/*', guard);
  try {
    const [d, t] = await Promise.all([
      wait(path),
      wait(path + '/timeline'),
      page.goto(url.href, { waitUntil: 'domcontentloaded' }),
    ]);
    const detail = await body(d),
      timeline = await body(t);
    const {
      items: [{ handle }],
    } = z
      .object({
        id: z.literal(id),
        items: z.tuple([z.object({ handle: z.string().min(1), name: z.literal(target.name) })]),
      })
      .parse(detail);
    const root = page.locator('.ia-root');
    await root.getByText(id, { exact: true }).waitFor();
    await root
      .locator('.ia-proposal-receipt')
      .getByText(/Reported by the authorized workflow|Informado pelo fluxo autorizado/)
      .waitFor();
    const article = root
      .locator('article.ia-requests')
      .filter({ has: page.getByRole('heading', { name: target.name, exact: true }) });
    const button = article.getByRole('button', { name: /^(Refresh|Atualizar) · / });
    const [p] = await Promise.all([
      wait(path + '/progress?child=' + encodeURIComponent(handle)),
      button.click(),
    ]);
    const capture = { detail, timeline, progress: await body(p) };
    checkCapture(capture, target, phase);
    await article.locator('button:enabled').waitFor();
    await root
      .getByText(
        phase === 'observed'
          ? /(?:Verified resources|Recursos verificados) · 1\/1/
          : /(?:Verified resources|Recursos verificados) · 0\/1/,
      )
      .waitFor();
    const text = (await article.innerText()).replace(/\s+/g, ' ');
    if (phase === 'observed') {
      assert(/Controller · (Verified|Verificado) · (Attempt|Tentativa) 1/.test(text));
      assert(/(Plan decision|Decisão do plano) · (Approved|Aprovado)/.test(text));
    } else if (phase === 'pending') {
      assert(/Controller · (pending|pendente) · (Attempt|Tentativa) 1/i.test(text));
      assert(!/Plan decision|Decisão do plano/.test(text));
    } else if (phase === 'plan') {
      assert(/(Plan decision|Decisão do plano) · (Pending|Pendente)/.test(text));
    } else {
      assert(
        !text.includes('Controller ·') &&
          /No cluster confirmation yet|Ainda sem confirmação do cluster/.test(text),
      );
    }
    assert(!blocked && page.url() === url.href);
    return capture;
  } finally {
    await page.unroute('**/*', guard);
  }
}
