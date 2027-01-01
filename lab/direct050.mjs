// INT-087 individual Offering with the compiled request worker and its real TLS client.
// Only the Scaffolder task envelope is synthetic. No administrator credentials or SCM.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigReader } from '@backstage/config';
import knex from 'knex';
import { parse } from 'yaml';
import { Local } from '../tests/localSqlite.ts';
import { client, runtime } from '../plugins/backend/dist/access.js';
import { readSettings, session } from '../plugins/backend/dist/libraries.js';
import { sha256 } from '../plugins/backend/dist/offering.js';
import { preloaded } from '../plugins/backend/dist/preloaded.js';
import { openStore, journalSettings } from '../plugins/backend/dist/requestStore.js';
import {
  confirm,
  receive,
  registerRequest,
  requestDetail,
} from '../plugins/backend/dist/requests.js';
import { releaseProfiles } from '../plugins/backend/dist/versions.js';

const [dir, stage] = process.argv.slice(2);
const read = (name) => readFileSync(join(dir, name), 'utf8').trim();
const save = (name, data) => writeFileSync(join(dir, name), data, { flag: 'wx', mode: 0o400 });
const { version, engine, api, integration, policy, expires } = JSON.parse(read('scope.json'));
const p = releaseProfiles[version],
  runner = p.runners.terraform;
assert(['argo', 'tekton'].includes(engine) && /^https:\/\/127\.0\.0\.1:\d+$/.test(api));
assert.deepEqual(p.readers, JSON.parse(readFileSync('conformance/lock.json', 'utf8')));
const user = 'user:default/author',
  namespace = 'direct',
  cluster = 'kind',
  dest = 'only';
const actions = ['consume', 'submitIntent', 'observeIntent', 'requests.readOwn'];
const profile = releaseProfiles['v0.8.7'];
const source = {
  repository: 'https://github.com/iacstack/iac-stack-controller',
  path: 'examples/terraform-nginx',
  revision: profile.revision,
  release: profile.version,
  engine,
  workflow: 'terraform-manual',
};
const entry = { kind: 'Offering', id: 'nginx', version: 'v1' };
const title = 'Kind NGINX';
const file = JSON.stringify({
  apiVersion: 'portal.iacstack.io/v1alpha3',
  wireProfile: 'native-json-v1',
  ...entry,
  title,
  source,
  reconciliation: { mode: 'Continuous' },
  lifecycle: { deletionPolicy: 'Retain' },
  schema: { type: 'object', additionalProperties: false, required: [], properties: {} },
});
const ref = { ...entry, digest: sha256(file) };
const snapshot = JSON.stringify({
  version: 'catalog/v1',
  revision: process.env.REVIEWED_SHA,
  files: { 'offerings/nginx/v1.yaml': file },
});
const scope = {
  cluster,
  namespace,
  team: 'lab',
  environment: 'lab',
  entities: [],
  api,
  caFile: join(dir, 'ca.crt'),
  deployment: {
    namespace: 'system-lab',
    name: 'portal',
    version,
    image: 'ghcr.io/iacstack/iacstack-controller@sha256:' + p.controllerSHA256,
    native: {
      revision: p.revision,
      readersVerified: true,
      bundle: p.readers.manifest,
      controllerSHA256: p.controllerSHA256,
      runnerSHA256: runner,
      crdsSHA256: p.crdsSHA256,
      integrationHashes: [integration],
    },
  },
  grants: [
    {
      user,
      identity: 'system:serviceaccount:direct:author',
      tokenFile: join(dir, 'author.token'),
      actions,
    },
  ],
};
const catalog = {
  id: 'platform',
  module: source.repository,
  source: {
    host: 'github.com',
    provider: 'github',
    owner: 'iacstack',
    repository: 'backstage-plugin-iacstack',
    branch: 'dev',
  },
  preloaded: { file: join(dir, 'catalog.json'), reviewed: true, digest: sha256(snapshot), expires },
  registry: { bindings: [source], entries: [{ ...ref, title, commit: process.env.REVIEWED_SHA }] },
  destinations: [
    {
      id: dest,
      cluster,
      namespace,
      delivery: 'kubernetesIntent',
      policy: {
        exclusive: true,
        admissionVerified: true,
        review: 'preapproved',
        revision: policy,
        expires,
      },
      nativeRuntime: {
        version,
        claimProtocol: 'ControllerClaimV1',
        bundle: p.readers.manifest,
        sourceRevision: p.revision,
        revision: integration,
        controller: p.controllerSHA256,
        runner,
        crds: p.crdsSHA256,
        readersVerified: true,
        engines: [engine],
        offerings: [ref.digest],
        checker: false,
      },
    },
  ],
  grants: [
    {
      id: 'author',
      mode: 'consume',
      subject: user,
      destinations: [dest],
      history: { own: true, group: false, direct: [dest] },
    },
  ],
};
const config = readSettings(
  new ConfigReader({ iacstack: { scopes: [scope], catalogs: [catalog] } }),
);
const who = () => session(config, user, new Set(actions), new Set());
const db = knex({
  client: Local,
  connection: { filename: join(dir, 'journal.db') },
  useNullAsDefault: true,
});
try {
  const store = await openStore(
    { getClient: async () => db, migrations: { skip: false } },
    journalSettings.parse({ tenant: 'lab', writesEnabled: true, replayDays: 90 }),
  );
  if (stage === 'preview') {
    save('catalog.json', snapshot);
    const raw = { catalog: 'platform', service: 'web-stack', mode: 'consume', ref, values: {} };
    const preview = await confirm(store, who(), raw, preloaded);
    assert.equal(preview.delivery, 'kubernetesIntent');
    assert.equal(preview.files.length, 1);
    const yaml = preview.files[0].content,
      doc = parse(yaml);
    assert.equal(doc.kind, 'IaCStack');
    assert.equal(doc.apiVersion, 'iacstack.io/v1alpha1');
    assert.equal(doc.metadata.name, 'web-stack');
    assert.equal(doc.metadata.namespace, namespace);
    assert.deepEqual(doc.spec.sourceRef, {
      repository: source.repository,
      path: source.path,
      version: source.revision,
    });
    assert.deepEqual(doc.spec.workflowRef, { name: source.workflow });
    save('intent.json', JSON.stringify(doc));
    save(
      'order.json',
      JSON.stringify({
        confirmation: preview.confirmation,
        stamp: preview.stamp,
        payload: JSON.stringify(raw),
      }),
    );
    console.log('PREVIEW', version, engine, doc.kind, sha256(yaml));
  } else {
    assert(['submit', 'observe'].includes(stage) && !process.env.KUBECONFIG);
    assert.equal(await runtime(await client(who().access[0]), true), version);
    const parameters = JSON.parse(read('order.json'));
    const id = parameters.confirmation;
    if (stage === 'submit') {
      const registration = await registerRequest(store, who(), preloaded, parameters);
      assert(registration.dispatchAllowed && registration.id === id);
      const task = 'local-intent';
      const readTask = async () => ({
        id: task,
        status: 'processing',
        spec: {
          parameters,
          user: { ref: user },
          templateInfo: { entityRef: 'template:default/iacstack-intent' },
          steps: [{ id: 'propose', action: 'iacstack:intent' }],
        },
      });
      const send = () =>
        receive(
          store,
          async () => who(),
          preloaded,
          { task, op: 'create', ...parameters },
          readTask,
        );
      const first = await send();
      assert(!first.stopped && !first.replay);
      assert((await send()).replay);
    }
    const { row, nodes } = await store.lookup(who(), id);
    assert(
      row.status === 'accepted' && nodes.length === 1 && nodes[0].uid && nodes[0].generation === 1,
    );
    if (stage === 'submit') {
      save('uid', nodes[0].uid);
      console.log('ACCEPTED', id, nodes[0].uid, 'one journal receipt, replay fenced');
    } else {
      assert.equal(nodes[0].uid, read('uid'));
      const events = await store.timeline(who(), id);
      const view = await requestDetail(store, who(), id, preloaded);
      assert.deepEqual(await store.timeline(who(), id), events);
      assert.equal(view.items.length, 1);
      const item = view.items[0];
      assert.equal(view.status, 'accepted');
      assert.equal(item.state, 'Verified');
      assert.equal(item.attempt, 1);
      assert.equal(item.approval, 'Approved');
      console.log('READBACK', id, nodes[0].uid, item.approval, item.state, item.attempt);
    }
  }
} finally {
  await db.destroy();
}
