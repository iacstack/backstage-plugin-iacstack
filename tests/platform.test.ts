import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  platformDiscovery,
  platformCapabilities,
  platformCatalog,
  previewComposition,
  verifyPackage,
  deliverComposition,
  observeComposition,
} from '../plugins/backend/src/platform';
import {
  childBinding,
  retainedAttempts,
  selectiveImpact,
} from '../plugins/backend/src/platformEvidence';
import { type Change } from '../plugins/backend/src/scm';
import { apiVersion } from '../plugins/backend/src/contract';
const bytes = (name: string) =>
  readFileSync('conformance/controller/0.9.0/763baf9/' + name + '.json', 'utf8');
const file = (name: string) => JSON.parse(bytes(name));
const now = Date.parse('2026-12-30T16:02:00Z');
const capabilities = file('capabilities'),
  catalog = file('catalog'),
  request = file('request'),
  ready = file('ready');
const pin = { ...request.spec.templateRef, commit: 'c'.repeat(40) };
const git = {
  mode: 'git' as const,
  repository: 'd'.repeat(64),
  base: 'e'.repeat(40),
  root: 'infra',
};
const direct = {
  mode: 'kubernetesIntent' as const,
  exclusive: true as const,
  admissionVerified: true as const,
  expires: '2026-12-31T16:03:00Z',
};
const config = {
  tenant: 'one',
  cluster: 'test',
  namespace: 'payments',
  configRevision: 'demo',
  policy: '9'.repeat(64),
  user: 'user:default/one',
  grant: 'db',
  pin,
};
const order = {
  model: 'composition',
  name: request.metadata.name,
  templateRef: request.spec.templateRef,
  parameters: request.spec.parameters,
};
const preview = (delivery: typeof git | typeof direct = git, input = order, view = catalog) =>
  previewComposition({ ...config, delivery }, capabilities, view, input, now);

test('platform v1 gates capabilities independently and refuses an absent or conflicting catalog pin', () => {
  assert.deepEqual(platformCapabilities(file('disabled'), 'demo', now), {
    composition: false,
    catalog: false,
    impact: false,
    attempts: false,
  });
  assert.deepEqual(platformCapabilities({ ...capabilities, history: 'disabled' }, 'demo', now), {
    composition: true,
    catalog: true,
    impact: true,
    attempts: false,
  });
  assert.throws(() => platformCapabilities(capabilities, 'demo', now + 60000));
  assert.throws(() => platformCapabilities(capabilities, 'changed', now));
  assert.deepEqual(platformCatalog(catalog, 'demo', []), []);
  assert.throws(() => platformCatalog(catalog, 'demo', [{ ...pin, commit: undefined }]));
  assert.throws(() =>
    platformCatalog(catalog, 'demo', [{ ...pin, digest: 'sha256:' + 'a'.repeat(64) }]),
  );
  const [entry] = platformCatalog(catalog, 'demo', [pin]);
  verifyPackage(pin, pin.commit, bytes('template'), entry);
  assert.throws(() => verifyPackage(pin, 'd'.repeat(40), bytes('template'), entry));
  assert.throws(() => verifyPackage(pin, pin.commit, bytes('template') + ' ', entry));
  assert.throws(() =>
    preview(git, { ...order, parameters: { ...order.parameters, size: 'whatever' } }),
  );
  assert.throws(() =>
    preview(git, { ...order, parameters: { ...order.parameters, workflow: 'private' } }),
  );
  assert.throws(() =>
    preview(git, { ...order, templateRef: { ...order.templateRef, digest: undefined } }),
  );
  assert.throws(() =>
    preview(git, order, { ...catalog, entries: [...catalog.entries, ...catalog.entries] }),
  );
});
test('public schema preserves false, zero, defaults, nested native types and denies unknown rules', () => {
  const c = structuredClone(catalog);
  const fields = c.entries[0].parameters;
  fields.enabled = { type: 'boolean', default: true };
  fields.count = { type: 'integer', minimum: 0, default: 1 };
  fields.nodes = {
    type: 'array',
    items: {
      type: 'object',
      properties: { n: { type: 'string', pattern: '^[a-z]+$', required: true } },
    },
  };
  const p = {
    ...order,
    parameters: { ...order.parameters, enabled: false, count: 0, nodes: [{ n: 'one' }] },
  };
  assert.deepEqual(preview(git, p, c).intent.spec.parameters, p.parameters);
  assert.equal(preview(git, order, c).intent.spec.parameters.count, undefined);
  p.parameters.nodes[0].n = '1';
  assert.throws(() => preview(git, p, c));
  fields.count.script = 'unknown';
  assert.throws(() => preview(git, order, c));
});
test('one identical Composition through either transport, no expansion, no fallback after failure', async () => {
  assert.equal(preview().specDigest, file('preview').specDigest);
  assert.deepEqual(preview().intent, request);
  const g = preview(),
    d = preview(direct);
  assert.deepEqual(g.intent, request);
  assert.equal(g.content, d.content);
  assert.notEqual(g.stamp, d.stamp);
  const files: Change[] = [];
  await deliverComposition(g.stamp, async () => g, {
    mode: 'git',
    task: 'task-1',
    scm: {
      read: async () => '',
      publish: async (change) => {
        files.push(change);
        return 'https://example.org/review/1';
      },
    },
  });
  assert.equal(files.length, 1);
  assert.equal(files[0].files.length, 1);
  assert.equal(files[0].files[0].content, d.content);
  assert.equal(files[0].files[0].path, 'infra/test/payments/payments-db.yaml');
  assert.equal(files[0].reserved.length, 3);
  const writes: string[] = [];
  const port = {
    mode: 'kubernetesIntent' as const,
    create: async (path: string, body: unknown) => {
      writes.push(path);
      assert.deepEqual(body, request);
      return { ...request, metadata: ready.metadata };
    },
  };
  await assert.rejects(deliverComposition(g.stamp, async () => d, port));
  await assert.rejects(deliverComposition(g.stamp, async () => g, port));
  assert.deepEqual(writes, []);
  const receipt = await deliverComposition(d.stamp, async () => d, port);
  assert.equal(receipt.state, 'awaitingReadback');
  assert.deepEqual(writes, [
    '/apis/iacstack.io/v1alpha1/namespaces/payments/iacstackcompositions?fieldValidation=Strict',
  ]);
  await assert.rejects(
    deliverComposition(d.stamp, async () => d, {
      ...port,
      create: async () => ({ ...ready, spec: { parameters: {} } }),
    }),
  );
  let calls = 0;
  await assert.rejects(
    deliverComposition(d.stamp, async () => d, {
      ...port,
      create: async () => {
        calls++;
        throw Error('lost');
      },
    }),
  );
  assert.equal(calls, 1);
});
test('only matching receipt, generation, immutable package and complete current children establish readiness', () => {
  const p = preview();
  assert.equal(observeComposition(p, ready.metadata, ready).complete, true);
  assert.equal(observeComposition(p, ready.metadata, file('partial')).complete, false);
  const missing = structuredClone(ready);
  missing.status.children = [];
  assert.equal(observeComposition(p, ready.metadata, missing).phase, 'Unknown');
  for (const key of ['commit', 'version', 'digest']) {
    const stale = structuredClone(ready);
    delete stale.status.template[key];
    assert.throws(() => observeComposition(p, ready.metadata, stale));
  }
  const changed = structuredClone(ready);
  changed.status.template.commit = 'f'.repeat(40);
  assert.throws(() => observeComposition(p, ready.metadata, changed));
  assert.throws(
    () => observeComposition(p, { ...ready.metadata, uid: 'recreated' }, ready),
    /IdentityChanged/,
  );
});
const history = file('history');
const parent = history.items[0].composition;
const ref = { namespace: 'payments', name: 'db', uid: history.stackUID, generation: 2 };
const auth = {
  scope: 'one',
  ref,
  parent,
  capabilities,
  configRevision: 'demo',
  allows: () => true,
};
const raw = { kind: 'IaCStack', apiVersion, metadata: ref, status: { executionHistory: history } };
test('bounded execution history binds the current UID and frozen parent, checks retention and invalidates changed pages', () => {
  const read = (params = {}, ctx = auth, stack = raw, at = now) =>
    retainedAttempts(ctx, stack, params, at);
  const r = read();
  assert.equal(r.items[0].outcome, 'Ready');
  assert.doesNotMatch(JSON.stringify(r), /parent-1|child-1|templateDigest/);
  assert.equal(read({ handle: r.items[0].handle }).items.length, 1);
  assert.equal(
    read({}, { ...auth, parent: { ...parent, templateCommit: 'd'.repeat(40) } }).items.length,
    0,
  );
  assert.equal(read({}, { ...auth, parent: undefined }).items.length, 0);
  const expired = structuredClone(raw);
  expired.status.executionHistory.items[0].expiresAt = new Date(now).toISOString();
  assert.equal(read({}, auth, expired).availability, 'Expired');
  assert.throws(() => read({}, { ...auth, allows: () => false }), /Forbidden/);
  assert.throws(
    () => read({}, auth, { ...raw, metadata: { ...ref, uid: 'same-name' } }),
    /IdentityChanged/,
  );
  assert.throws(
    () =>
      read({}, auth, {
        ...raw,
        status: { executionHistory: { ...history, stackUID: 'same-name' } },
      }),
    /IdentityChanged/,
  );
  const two = structuredClone(raw),
    w = two.status.executionHistory;
  w.items.push({ ...w.items[0], ordinal: 2, id: 'run-2', sequence: 2 });
  w.nextOrdinal = 3;
  const page = read({ limit: 1 }, auth, two);
  assert.equal(page.items[0].sequence, 2);
  const next = { limit: 1, cursor: page.nextCursor };
  assert.equal(read(next, auth, two).items[0].sequence, 1);
  assert.throws(() => read(next, { ...auth, scope: 'another' }, two), /PageChanged/);
  assert.throws(() => read(next, auth, raw), /PageChanged/);
});
test('impact is the authorized Controller verdict per edge and never a client-computed check', () => {
  const view = file('impact');
  const source = {
    ref: { ...ref, name: 'network', uid: 'network-1' },
    revision: 'rev2',
    sequence: 2,
  };
  for (const row of view.items) {
    const metadata = { ...ref, uid: row.targetUID, generation: row.targetGeneration };
    const ctx = { ...auth, ref: metadata };
    const target = { ...raw, metadata, status: { dependencyImpactV2: view } };
    const result = selectiveImpact(ctx, target, source, now);
    assert.equal(result.assessment, row.assessment);
    assert.notEqual(result.checkState, 'Requested');
    assert.equal(
      selectiveImpact(ctx, target, { ...source, revision: 'new' }, now).assessment,
      'Stale',
    );
    assert.equal(
      selectiveImpact(ctx, target, { ...source, ref: { ...source.ref, uid: 'new' } }, now)
        .assessment,
      'Unknown',
    );
    assert.throws(
      () =>
        selectiveImpact(
          { ...ctx, allows: (_, r) => r.uid !== source.ref.uid },
          target,
          source,
          now,
        ),
      /Forbidden/,
    );
  }
});

test('18f993b projections handle incomplete edges, opaque source digests and explicit HistoryGap', () => {
  const data = structuredClone(raw);
  const w = data.status.executionHistory;
  w.items[0].resolvedRevision = 'sha256:' + 'a'.repeat(64);
  assert.equal(
    retainedAttempts(auth, data, {}, now).items[0].revision,
    w.items[0].resolvedRevision,
  );
  delete w.items;
  w.partial = true;
  w.reason = 'HistoryGap';
  const gap = retainedAttempts(auth, data, {}, now);
  assert.ok(gap.partial && gap.availability === 'Unavailable');
  const edge = {
    targetUID: ref.uid,
    targetGeneration: ref.generation,
    sourceName: 'network',
    assessment: 'Unknown',
    reason: 'Unavailable',
  };
  const view = { schema: 'iacstack.io/impact/v2', items: [edge], partial: true };
  const target = { ...raw, status: { dependencyImpactV2: view } };
  const source = { ref: { ...ref, name: 'network', uid: 'net-1' }, sequence: 2, revision: 'abc' };
  assert.equal(selectiveImpact(auth, target, source, now).assessment, 'Unknown');
  Object.assign(edge, { sourceUID: 'net-1', assessment: 'NotSubscribed' });
  assert.equal(selectiveImpact(auth, target, source, now).assessment, 'NotSubscribed');
  assert.equal(selectiveImpact(auth, target, { ref: source.ref }, now).assessment, 'NotSubscribed');
  Object.assign(edge, { assessment: 'Affected', sourceSequence: 2, sourceRevision: 'abc' });
  assert.equal(selectiveImpact(auth, target, { ref: source.ref }, now).assessment, 'Stale');
});

test('discovery performs only named ConfigMap reads in the trusted namespace', async () => {
  const trusted = {
    namespace: 'platform',
    audience: 'payments-public',
    configRevision: 'demo',
    pins: [pin],
  };
  const reads: string[] = [];
  const reader = {
    allowed: async () => true,
    get: async (path: string) => {
      reads.push(path);
      const name = path.split('/').at(-1);
      return {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: { namespace: 'platform', name },
        data:
          name === trusted.audience
            ? { 'catalog.json': bytes('catalog') }
            : { 'capabilities.json': bytes('capabilities') },
      };
    },
  };
  assert.equal((await platformDiscovery(trusted, reader, now)).entries.length, 1);
  assert.deepEqual(reads, [
    '/api/v1/namespaces/platform/configmaps/iacstack-capabilities',
    '/api/v1/namespaces/platform/configmaps/payments-public',
  ]);
  await assert.rejects(platformDiscovery(trusted, { ...reader, allowed: async () => false }, now));
  assert.equal(reads.length, 2);
});
test('a matching child name cannot substitute for a protected parent and immutable revision', () => {
  const owner = { ...parent, renderDigest: 'f'.repeat(64) };
  const annotations = Object.fromEntries(
    Object.entries(owner).map(([k, v]) => ['iacstack.io/composition-' + k, v]),
  );
  const stack = { ...raw, metadata: { ...ref, annotations } };
  assert.deepEqual(childBinding(stack, ref, owner), owner);
  assert.throws(() => childBinding(stack, { ...ref, uid: 'new' }, owner));
  delete annotations['iacstack.io/composition-templateCommit'];
  assert.throws(() => childBinding(stack, ref, owner));
});
