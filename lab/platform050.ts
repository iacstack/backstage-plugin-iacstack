// Optional, pre-provisioned loopback lab. Never reads a kubeconfig. The
// Scaffolder task is simulated. The mapped identity and Kubernetes API are real.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import knex from 'knex';
import { Local } from '../tests/localSqlite';
import { labRevision, settings } from '../plugins/backend/dist/access.js';
import { session } from '../plugins/backend/dist/libraries.js';
import { labCatalog } from '../plugins/backend/dist/platformLab.js';
import { openStore, journalSettings } from '../plugins/backend/dist/requestStore.js';
import {
  confirm,
  receive,
  registerRequest,
  requestDetail,
} from '../plugins/backend/dist/requests.js';

import {
  observeComposition,
  platformCapabilities,
  previewComposition,
  verifyPackage,
} from '../plugins/backend/dist/platform.js';

const lock = JSON.parse(readFileSync('conformance/controller/0.9.0/revision.json', 'utf8'));
assert.equal(labRevision, lock.revision, 'compiled backend revision differs from the contract');
const vectors = 'conformance/controller/0.9.0/' + labRevision.slice(0, 7);
const jsonAt = (dir: string, file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8'));

// Consume only public documents. This path never opens a store, obtains a
// credential, submits a request, or attests a host. Only fixtures use a fixed clock.
function checkPreview(dir: string, fixture: boolean) {
  const read = (file: string) => jsonAt(dir, file + '.json');
  const caps = read('capabilities'),
    catalog = read('catalog'),
    request = read('request');
  const cli = read('preview');
  const now = fixture ? Date.parse('2026-01-01T00:00:00Z') : Date.now();
  const commit = fixture
    ? read('ready').status.template.commit
    : readFileSync(join(dir, 'commit'), 'utf8').trim();
  const expected = fixture ? 'demo' : 'catalog-' + labRevision.slice(0, 12);
  assert.deepEqual(platformCapabilities(caps, expected, now), {
    composition: true,
    catalog: true,
    impact: true,
    attempts: false,
  });
  assert.equal(cli.configRevision, expected);
  assert.equal(cli.validationScope, 'PublicSchema');
  const { templateRef, parameters } = request.spec;
  assert.equal(cli.name, request.metadata.name);
  assert.equal(cli.namespace, request.metadata.namespace);
  assert.deepEqual(cli.templateRef, templateRef);
  const pin = { ...templateRef, commit };
  verifyPackage(
    pin,
    commit,
    readFileSync(join(dir, 'template.json'), 'utf8'),
    catalog.entries.find(
      (entry: { name: string; version: string }) =>
        entry.name === pin.name && entry.version === pin.version,
    ),
  );
  const preview = previewComposition(
    {
      tenant: 'lab',
      user: 'user:default/reviewer',
      cluster: 'isolated',
      namespace: request.metadata.namespace,
      grant: 'preview',
      policy: 'a'.repeat(64),
      configRevision: expected,
      pin,
      delivery: { mode: 'git', repository: 'b'.repeat(64), base: 'c'.repeat(40), root: 'infra' },
    },
    caps,
    catalog,
    { model: 'composition', name: request.metadata.name, templateRef, parameters },
    now,
  );
  assert.equal(preview.specDigest, cli.specDigest);
  assert.deepEqual(preview.childIDs, cli.items);
  assert.deepEqual(preview.intent, { ...request, spec: { suspend: false, ...request.spec } });
  console.log(
    JSON.stringify({
      stage: fixture ? 'preflight' : 'kind-preview',
      controller: labRevision,
      history: caps.history,
      outputContracts: caps.outputContracts,
      digest: preview.specDigest,
    }),
  );
  return preview;
}

async function main() {
  const [dir, stage] = process.argv.slice(2);
  if (stage === 'preflight') return checkPreview(vectors, true);
  if (stage === 'kind-preview') return checkPreview(dir, false);
  if (stage === 'kind-intent') {
    const preview = checkPreview(dir, false);
    writeFileSync(join(dir, 'intent.json'), preview.content, { flag: 'wx', mode: 0o600 });
    return;
  }
  if (stage === 'kind-readback') {
    const preview = checkPreview(dir, false);
    const observation = observeComposition(
      preview,
      jsonAt(dir, 'receipt.json'),
      jsonAt(dir, 'parent.json'),
    );
    assert(
      observation.complete && observation.phase === 'Ready' && observation.children.length === 1,
    );
    console.log(
      'READBACK compiled backend matched admitted parent, template, generation and Ready child',
    );
    return;
  }
  assert(
    dir &&
      ['create', 'blocked', 'read', 'history', 'impact', 'matched', 'recreated'].includes(stage),
  );
  const json = (file: string) => jsonAt(dir, file);
  const scopes = settings.parse([json('lab-profile.json')]),
    [s] = scopes,
    [grant] = s.grants;
  assert(s.platformLab?.direct && s.namespace === 'payments' && s.grants.length === 1);
  const p = session(
    { scopes, catalogs: [] },
    grant.user,
    new Set(grant.actions),
    new Set<string>(),
  );
  const repo = async () => {
    throw Error('Unexpected Git access');
  };
  const db = knex({
    client: Local,
    connection: { filename: join(dir, 'lab.db') },
    useNullAsDefault: true,
  });
  try {
    const store = await openStore(
      { getClient: async () => db, migrations: { skip: false } },
      journalSettings.parse({ tenant: 'lab', writesEnabled: true, replayDays: 90 }),
    );
    if (stage === 'create') {
      const { entries } = await labCatalog(p, s.cluster, s.namespace);
      assert.equal(entries.length, 1);
      const vector = jsonAt(vectors, 'request.json');
      if (s.platformLab.pins[0].version === '2.0.0') {
        vector.metadata.name = 'payments-pair';
        const { name, version, digest } = s.platformLab.pins[0];
        vector.spec.templateRef = { name, version, digest };
      }
      const raw = {
        model: 'composition',
        mode: 'consume',
        cluster: s.cluster,
        namespace: s.namespace,
        name: vector.metadata.name,
        templateRef: vector.spec.templateRef,
        parameters: vector.spec.parameters,
      };
      await assert.rejects(
        confirm(
          store,
          p,
          { ...raw, templateRef: { ...raw.templateRef, digest: 'sha256:' + 'a'.repeat(64) } },
          repo,
        ),
      );
      const preview = await confirm(store, p, raw, repo);
      assert('specDigest' in preview && preview.specDigest === json('cli.json').specDigest);
      assert.equal(preview.files.length, 1);
      assert.deepEqual(JSON.parse(preview.files[0].content), vector);
      const input = {
        confirmation: preview.confirmation,
        stamp: preview.stamp,
        payload: JSON.stringify(raw),
      };
      const registration = await registerRequest(store, p, repo, input);
      assert(registration.dispatchAllowed);
      writeFileSync(join(dir, 'request.id'), registration.id, { mode: 0o600 });
      const task = async (id: string) => ({
        id,
        status: 'processing',
        spec: {
          user: { ref: p.user },
          templateInfo: { entityRef: 'template:default/iacstack-intent' },
          steps: [{ id: 'propose', action: 'iacstack:intent' }],
          parameters: input,
        },
      });
      const submit = () =>
        receive(store, async () => p, repo, { ...input, task: 'lab-worker', op: 'create' }, task);
      const effect = await submit();
      assert(!effect.stopped);
      assert((await submit()).replay);
    }
    const id = readFileSync(join(dir, 'request.id'), 'utf8');
    const journal = await store.timeline(p, id);
    const view = await requestDetail(store, p, id, repo);
    assert.deepEqual(await store.timeline(p, id), journal);
    const { nodes } = await store.lookup(p, id);
    assert.equal(nodes.length, 1);
    assert(nodes[0].uid && nodes[0].generation === 1);
    const progress = view.composition;
    console.log(
      JSON.stringify({
        stage,
        status: view.status,
        phase: progress?.phase,
        verified: progress?.complete,
        reason: view.reason ?? (progress && 'reason' in progress ? progress.reason : undefined),
        digest: progress?.specDigest,
        children: progress?.children.length,
      }),
    );
    if (stage === 'recreated') {
      assert.equal(progress, undefined);
      assert.equal(view.reason, 'unavailable');
      return;
    }
    if (stage === 'create') return;
    assert(progress && progress.specDigest === json('cli.json').specDigest);
    if (stage === 'blocked') {
      assert(
        !progress.complete &&
          progress.phase === 'Blocked' &&
          'reason' in progress &&
          progress.reason === 'PinUnavailable',
      );
      assert.equal(progress.children.length, 0);
    }
    if (stage === 'impact') {
      const impacts = progress.children.find((c) => c.id === 'database')?.impacts;
      assert(!progress.complete && impacts?.length === 1);
      assert.equal(impacts[0].source, 'network');
      assert.equal(impacts[0].assessment, 'NotSubscribed');
      const restricted = session(
        { scopes, catalogs: [] },
        grant.user,
        new Set(grant.actions.filter((v) => v !== 'requests.readImpact')),
        new Set<string>(),
      );
      const denied = await requestDetail(store, restricted, id, repo);
      assert(
        denied.composition?.children.length === 2 &&
          denied.composition.children.every((c) => !c.impacts),
      );
      console.log('Controller V2 NotSubscribed and scoped denial verified');
    }
    if (stage === 'history') {
      assert(journal.length > 0 && progress.children.length > 0);
      assert('historyReason' in progress && progress.historyReason === 'attemptsDisabled');
      assert(progress.children.every((child) => !('attempts' in child) && !!child.phase));
      assert(!JSON.stringify(view).includes('executionHistory'));
      const restricted = session(
        { scopes, catalogs: [] },
        grant.user,
        new Set(grant.actions.filter((v) => v !== 'requests.readAttempts')),
        new Set<string>(),
      );
      const denied = await requestDetail(store, restricted, id, repo);
      assert(
        denied.composition &&
          'historyReason' in denied.composition &&
          denied.composition.historyReason === 'attemptsDenied',
      );
      assert(denied.composition.children.every((child) => !('attempts' in child)));
      const revoked = session(
        { scopes, catalogs: [] },
        grant.user,
        new Set(grant.actions.filter((v) => v !== 'requests.readOwn')),
        new Set<string>(),
      );
      await assert.rejects(requestDetail(store, revoked, id, repo));
      assert.deepEqual(await store.timeline(p, id), journal);
      console.log('Current status, separate journal, disabled attempts and revocation verified');
    }
    if (stage === 'matched') {
      assert(
        'templateCommit' in progress && progress.templateCommit === s.platformLab.pins[0].commit,
      );
      assert.equal(progress.children.length, 1);
      assert(!progress.complete);
    }
  } finally {
    await db.destroy();
  }
}
main().catch(() => {
  console.error('Platform check failed at the selected stage. Inspect the private lab.');
  process.exitCode = 1;
});
