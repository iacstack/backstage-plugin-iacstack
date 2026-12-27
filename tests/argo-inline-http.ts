// Run after npm run build with tsx --test tests/argo-inline-http.ts.
// The local fixture replaces only the outbound transport client in this process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import express from 'express';
import { inlineFixture, reader, previewText } from './argo-inline-fixture';
import { stack, workflow } from './evidence-fixture';

// Also exercise the same routes from an extracted local npm pack installation.
const compiled = createRequire(
  process.env.IACSTACK_TEST_BACKEND_ENTRY ?? process.cwd() + '/plugins/backend/dist/index.js',
);
const api: typeof import('../plugins/backend/src/access') = compiled('./access');
const { router }: typeof import('../plugins/backend/src/router') = compiled('./router');

test('compiled Operations and Review GET routes use the frozen Argo attempt', async (t) => {
  const app = express();
  const { s, w } = inlineFixture();
  const earlier = inlineFixture(1, 'previous', 'earlier');
  let c = reader(s, [w, earlier.w]);
  assert.equal(await api.runtime(c), 'v0.8.0');
  t.mock.method(api, 'client', async (a: typeof c) => {
    assert.equal(a.grant.identity, 'portal:reviewer');
    return c;
  });
  app.use(
    router(
      async () => ({ user: c.grant.user, access: [c] }),
      async () => {
        throw new Error('Unexpected SCM call');
      },
    ),
  );
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const get = async (route: string) => {
    const r = await fetch('http://127.0.0.1:' + address.port + '/v1/east/ops/agent/s/' + route);
    const value = await r.json();
    assert.equal(r.status, 200, route);
    assert.match(r.headers.get('cache-control') ?? '', /no-store/);
    return value;
  };
  const operations = async () => {
    const steps = await get('steps?workflow=w');
    assert.equal(steps.find((row: { id: string }) => row.id === 'plan').logs, true);
    assert.equal((await get('logs?workflow=w&node=plan')).content, 'plan complete\n');
    assert.equal((await get('artifact?workflow=w&node=plan&name=review')).content, previewText);
  };
  await operations();
  const history = await get('history');
  assert.equal(history.partial, false);
  assert.equal(history.attempts.length, 2);
  assert.equal((await get('steps?workflow=previous')).length, 2);
  const review = await get('review');
  assert.equal(review.verified, true);
  assert.equal(review.content, previewText);
  assert.equal(review.receipt, (await get('review')).receipt);
  c = reader(stack, [workflow]);
  await operations();
});
