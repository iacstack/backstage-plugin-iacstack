// Run after build. Use the compiled broker with a retained task fixture and no external access.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const express = require('express');
const { parse } = require('yaml');
const { ConfigReader } = require('@backstage/config');
const { router } = require('../plugins/backend/dist/router');
const { session, readSettings } = require('../plugins/backend/dist/libraries');
const { observeTask } = require('../plugins/backend/dist/proposals');

for (const name of ['golden', 'instance', 'environment'])
  test('compiled host route protects task and catalog observations · ' + name, async (t) => {
    const user = 'user:default/designer';
    const settings = readSettings(
      new ConfigReader(parse(readFileSync('examples/central-catalog.yaml', 'utf8'))),
    );
    const designer = session(settings, user, new Set(['design']), new Set());
    const template = parse(readFileSync('examples/' + name + '.yaml', 'utf8'));
    const task = {
      id: 'abc',
      status: 'processing',
      spec: {
        user: { ref: user },
        templateInfo: { entityRef: 'template:default/' + template.metadata.name },
        steps: template.spec.steps,
        parameters:
          name === 'golden'
            ? { payload: '{}' }
            : { name: 'web', size: 'small', environment: 'dev' },
        output: template.spec.output,
      },
    };
    const repo = async () => {
      throw Error('No SCM calls expected');
    };
    const app = express();
    app.use(
      '/api/iacstack',
      router(
        async () => designer,
        repo,
        undefined,
        (p, req, id) => observeTask(p, id, async () => task, repo),
      ),
    );
    const server = app.listen(0, '127.0.0.1');
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    await once(server, 'listening');
    const get = (path) =>
      fetch('http://127.0.0.1:' + server.address().port + '/api/iacstack/v1/' + path);
    const result = await get('proposals/abc');
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await result.json(), { state: 'submitted' });
    assert.equal((await get('proposals/other')).status, 403);
    task.spec.user.ref = 'user:default/another';
    assert.equal((await get('proposals/abc')).status, 403);
    assert.equal((await get('fleet?area=studio')).status, 200);
    assert.equal((await get('fleet?area=catalog')).status, 403);
  });
