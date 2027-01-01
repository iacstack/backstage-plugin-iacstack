import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ConfigReader } from '@backstage/config';
import { access, settings } from '../plugins/backend/src/access';
import { capture, evidence } from '../plugins/backend/src/proposals';
import { sha256 } from '../plugins/backend/src/offering';
import { createIacstackBackend, type HostPublishing } from '../plugins/backend/src/index';
import { createScaffolderModule } from '../plugins/backend/src/scaffolder';
import { repository, type Context } from '../plugins/backend/src/scm';

const config = new ConfigReader({});
const base = 'a'.repeat(40),
  head = 'b'.repeat(40),
  task = 'task-1';
const user = 'user:default/client';
const subject = {
  contract: 'v1',
  repositoryKey: 'approved',
  bindingRevision: 'config-v1',
  repository: 'https://forge.example.org/team/infra',
  target: 'main',
} as const;
const publishing = {
  contract: subject.contract,
  repositoryKey: subject.repositoryKey,
  bindingRevision: subject.bindingRevision,
  writer: 'review',
  reader: 'broker',
  reviewPath: 'pulls',
};
const catalog = {
  provider: 'registered',
  host: 'forge.example.org',
  owner: 'team',
  repository: 'infra',
  branch: 'main',
  publishing,
  module: 'https://github.com/example/modules',
  revision: base,
  templates: ['instance'],
  aliases: { network: 'net', ec2: 'server', database: 'database', ansible: 'agent' },
};
const destination = {
  cluster: 'east',
  namespace: 'ops',
  environment: 'sandbox',
  team: 'alpha',
  entities: [],
  api: 'https://kube.example.org',
  deployment: { namespace: 'system', name: 'portal', version: 'v0.6.0' },
  grants: [{ user, identity: 'portal:client', tokenFile: '/unused', actions: ['template'] }],
  catalog,
};
const path = 'infra/east/ops/service.json',
  content = '{"kind":"IaCStack"}\n';
const change = {
  files: [{ path, content }],
  base,
  head: 'iacstack/' + 'e'.repeat(32),
  title: 'Request service',
  description: 'Backstage. Task task-1. Review target and ownership.',
  reserved: [path, path.replace('.json', '.yaml'), path.replace('.json', '.yml')],
};
const files = [{ path, digest: sha256(content) }];
const expected = { base, branch: change.head, task, files };
const url = subject.repository + '/pulls/31';
const blob = { path, content, mode: '100644' as const };
const review = {
  number: 31,
  branch: change.head,
  repository: subject.repository,
  target: 'main',
  task,
  url,
  complete: true as const,
  additionsOnly: true as const,
  autoMerge: false as const,
  createdAt: '2026-12-30T00:00:00Z',
  head,
  parents: [base] as [string],
  files: [blob],
  state: 'open' as const,
};

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'host-publishing-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const scope = settings.parse([destination])[0];
  const calls: string[] = [];
  const fault = { lost: false, candidates: [31], inspect: {}, conflict: false };
  const bindings: HostPublishing = {
    readers: [
      {
        ...subject,
        id: 'broker',
        create: () => ({
          revision: async () => base,
          read: async (path, commit) => ({ ...blob, path, commit }),
          prepare: async (branch, reserved) => {
            assert.equal(branch, change.head);
            assert.deepEqual(reserved, change.reserved);
            return { base, conflicts: fault.conflict ? [path] : [], branchExists: false };
          },
          find: async (query) => {
            calls.push('find');
            assert.deepEqual(query.files, files);
            return fault.candidates;
          },
          inspect: async (id) => {
            calls.push('inspect');
            assert.equal(id, 31);
            return { ...review, ...fault.inspect };
          },
        }),
      },
    ],
    writers: [
      {
        ...subject,
        id: 'review',
        create: () => async (frozen, ctx) => {
          calls.push('write');
          assert.equal(ctx.task.id, task);
          assert.equal('output' in ctx, false);
          assert.equal('input' in ctx, false);
          assert.equal('checkpoint' in ctx, false);
          assert.ok(Object.isFrozen(frozen) && Object.isFrozen(frozen.files[0]));
          assert.equal(frozen.files[0].digest, files[0].digest);
          assert.notEqual(ctx.workspacePath, dir);
          assert.equal(await readFile(join(ctx.workspacePath, path), 'utf8'), content);
          if (fault.lost) throw Error('lost after publication');
          return 31;
        },
      },
    ],
  };
  const ctx: Context = {
    task: { id: task },
    createTemporaryDirectory: async () => dir,
    getInitiatorCredentials: async () => {
      throw Error('unexpected');
    },
  };
  const principal = { user, access: access([scope], user, new Set(['template'])) };
  const track = capture(
    repository(config, bindings),
    principal,
    { name: 'service', environment: 'sandbox', size: 'small' },
    task,
    'instance',
  );
  const submit = async () => (await track.bound(scope, ctx)).publish(change);
  return { scope, ctx, fault, bindings, calls, submit, track };
}

test('startup identity, version and independent reader capability gate every host write', async (t) => {
  const { bindings, scope, ctx, calls, fault } = await fixture(t);
  const reader = bindings.readers[0],
    writer = bindings.writers![0];
  assert.ok(createIacstackBackend({ readers: bindings.readers }));
  assert.ok(createScaffolderModule(bindings));
  assert.throws(() => repository(config, { readers: [reader, reader] }));
  assert.throws(() => repository(config, { readers: [reader], writers: [writer, writer] }));
  assert.throws(() => repository(config, { readers: [{ ...reader, contract: 'v0' as 'v1' }] }));
  assert.throws(() =>
    settings.parse([
      {
        ...destination,
        catalog: { ...catalog, publishing: { ...publishing, action: 'publish:evil' } },
      },
    ]),
  );
  assert.throws(() =>
    settings.parse([{ ...destination, catalog: { ...catalog, provider: 'github' } }]),
  );
  for (const changed of [
    { id: 'other' },
    { target: 'other' },
    { bindingRevision: 'stale' },
    { repository: 'https://other.example.org/team/infra' },
  ]) {
    await assert.rejects(repository(config, { readers: [{ ...reader, ...changed }] })(scope));
    const writerApi = await repository(config, {
      readers: [reader],
      writers: [{ ...writer, ...changed }],
    })(scope, ctx);
    await assert.rejects(writerApi.publish(change));
  }
  const readOnly = await repository(config, { readers: [reader] })(scope);
  await assert.rejects(readOnly.publish(change));
  await assert.rejects(readOnly.read('../unsafe', base));
  await assert.rejects(readOnly.snapshot!(base, { owners: [], reviewers: [] }));
  assert.equal(await readOnly.read('offerings/commerce/v1.yaml', base), content);
  const limited = await repository(config, {
    readers: [{ ...reader, create: () => ({ revision: async () => base }) }],
    writers: [writer],
  })(scope, ctx);
  await assert.rejects(limited.publish(change));
  const repo = repository(config, bindings);
  await assert.rejects((await repo(scope, { ...ctx, isDryRun: true })).publish(change));
  await assert.rejects(
    (await repo(scope, { ...ctx, signal: AbortSignal.abort() })).publish(change),
  );
  await assert.rejects((await repo(scope, ctx)).publish({ ...change, base: head }));
  await assert.rejects(
    (await repo(scope, ctx)).publish({ ...change, files: [{ path: '../unsafe', content }] }),
  );
  fault.conflict = true;
  await assert.rejects((await repo(scope, ctx)).publish(change));
  assert.deepEqual(calls, []);
});

for (const lost of [false, true])
  test(
    'immutable host publication with ' + (lost ? 'read-only recovery' : 'direct verification'),
    async (t) => {
      const { bindings, scope, submit, track, fault, calls } = await fixture(t);
      fault.lost = lost;
      assert.equal(await submit(), url);
      assert.deepEqual(calls, lost ? ['write', 'find', 'inspect'] : ['write', 'inspect']);
      const proof = evidence.parse(JSON.parse(track.receipt()!).proof);
      assert.equal(proof.receipt?.task, task);
      assert.equal(proof.receipt?.version, 'v1');
      assert.equal(proof.receipt?.url, url);
      assert.equal(proof.receipt?.base, base);
      assert.ok(!track.receipt()!.includes('IaCStack'));
      const reader = await repository(config, { readers: bindings.readers })(scope);
      const check = () => reader.observe!(31, change.head, files, proof.head, proof.receipt);
      assert.equal((await check()).observation.state, 'open');
      fault.inspect = { state: 'closed' };
      assert.equal((await check()).observation.state, 'closed');
      const merge = {
        mergedAt: '2026-12-30T00:01:00Z',
        commit: 'c'.repeat(40),
        reviewedHead: head,
        files: [blob],
      };
      fault.inspect = { state: 'merged', merge };
      assert.equal((await check()).observation.commit, merge.commit);
      for (const invalid of [
        { state: 'merged' },
        { state: 'merged', merge: { ...merge, files: [{ ...blob, content: 'changed' }] } },
        { state: 'merged', merge: { ...merge, reviewedHead: base } },
        { task: 'other' },
        { head: base },
        { parents: [head] },
        { parents: [base, base] },
        { branch: 'other' },
        { target: 'other' },
        { url: 'https://untrusted.example.org/' },
        { repository: 'https://untrusted.example.org/' },
        { files: [blob, blob] },
        { files: [{ ...blob, mode: '100755' }] },
        { files: [{ ...blob, content: 'wrong' }] },
        { additionsOnly: false },
        { complete: false },
        { autoMerge: true },
      ]) {
        fault.inspect = invalid;
        await assert.rejects(check());
      }
      fault.inspect = {};
      await assert.rejects(reader.observe!(31, change.head, files, head));
      await assert.rejects(
        reader.observe!(31, change.head, files, head, {
          ...proof.receipt!,
          binding: 'd'.repeat(64),
        }),
      );
      assert.equal(calls.filter((c) => c === 'write').length, 1);
    },
  );

test('missing or ambiguous remote evidence never replays a host write', async (t) => {
  for (const ids of [[], [31, 32]]) {
    const { scope, bindings, submit, track, fault, calls } = await fixture(t);
    fault.lost = true;
    fault.candidates = ids;
    await assert.rejects(submit());
    assert.equal(track.receipt(), undefined);
    const reader = await repository(config, { readers: bindings.readers })(scope);
    await assert.rejects(reader.find!(expected));
    assert.deepEqual(calls, ['write', 'find', 'find']);
  }
});
