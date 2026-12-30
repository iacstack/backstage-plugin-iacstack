// Optional, pre-provisioned loopback lab. Never reads a kubeconfig. The
// Scaffolder task is simulated. The mapped identity and Kubernetes API are real.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import knex from 'knex';
import { Local } from '../tests/localSqlite';
import { settings } from '../plugins/backend/src/access';
import { session } from '../plugins/backend/src/libraries';
import { labCatalog } from '../plugins/backend/src/platformLab';
import { openStore, journalSettings } from '../plugins/backend/src/requestStore';
import { confirm, receive, registerRequest, requestDetail } from '../plugins/backend/src/requests';

async function main() {
  const [dir, stage] = process.argv.slice(2);
  assert(
    dir &&
      ['create', 'blocked', 'read', 'history', 'impact', 'matched', 'recreated'].includes(stage),
  );
  const json = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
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
      const vector = JSON.parse(
        readFileSync('conformance/controller/0.9.0/763baf9/request.json', 'utf8'),
      );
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
    const view = await requestDetail(store, p, id, repo);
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
      const receipt = progress.children[0]?.attempts;
      assert(!progress.complete && receipt?.availability === 'Available');
      assert.equal(receipt.items.length, 1);
      assert.equal(receipt.items[0].outcome, 'Failed');
      assert.equal(receipt.items[0].sequence, 1);
      assert.equal(receipt.items[0].closure, 'Confirmed');
      const restricted = session(
        { scopes, catalogs: [] },
        grant.user,
        new Set(grant.actions.filter((v) => v !== 'requests.readAttempts')),
        new Set<string>(),
      );
      const denied = await requestDetail(store, restricted, id, repo);
      assert(denied.composition?.children.length === 1 && !denied.composition.children[0].attempts);
      const revoked = session(
        { scopes, catalogs: [] },
        grant.user,
        new Set(grant.actions.filter((v) => v !== 'requests.readOwn')),
        new Set<string>(),
      );
      await assert.rejects(requestDetail(store, revoked, id, repo));
      console.log('One failed receipt, scoped denial and revocation verified');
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
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
