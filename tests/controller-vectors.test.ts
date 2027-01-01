import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { labRevision } from '../plugins/backend/src/access';

const directory = 'conformance/controller/0.9.0/';
const lock = JSON.parse(readFileSync(directory + 'revision.json', 'utf8'));
const base = directory + lock.revision.slice(0, 7) + '/';
const read = (file: string) => readFileSync(base + file);
const digest = (file: string) => createHash('sha256').update(read(file)).digest('hex');
const vector = (file: string) => JSON.parse(read(file + '.json').toString());

test('platform-v1 vectors match the pinned upstream checksums byte for byte', () => {
  assert.equal(lock.revision, '81e31b07149e99becf37a5012faa8b7c2860ff6c');
  assert.equal(lock.revision, labRevision);
  assert.equal(lock.tree, '546cbe4a88e8099bb2b0092a7600da9b7323060c');
  assert.equal(lock.path, 'tests/contract/conformance/platform-v1');
  assert.equal(digest('README.md'), lock.readmeSHA256);
  assert.equal(digest('SHA256SUMS'), lock.checksumsSHA256);
  const files = ['README.md', 'SHA256SUMS'];
  for (const line of read('SHA256SUMS').toString().trimEnd().split('\n')) {
    const match = /^([a-f0-9]{64})  ([a-z-]+\.(?:json|yaml))$/.exec(line);
    assert(match);
    const [, hash, file] = match;
    assert.equal(digest(file), hash, file);
    files.push(file);
  }
  assert(!files.includes('history.json'));
  assert.deepEqual(files.sort(), readdirSync(base).sort());
});

test('platform-v1 request and current observations bind the same template and child', () => {
  const request = vector('request');
  const catalog = vector('catalog');
  const capabilities = vector('capabilities');
  const disabled = vector('disabled');
  const { name, version, digest: templateDigest } = catalog.entries[0];
  assert.equal(templateDigest, 'sha256:' + digest('template.json'));
  assert.equal(capabilities.configRevision, catalog.configRevision);
  for (const feature of ['catalog', 'composition', 'outputContracts']) {
    assert.equal(disabled[feature], 'disabled');
    assert.notEqual(capabilities[feature], disabled[feature]);
  }
  assert.deepEqual(request.spec.templateRef, { name, version, digest: templateDigest });
  const partial = vector('partial');
  const ready = vector('ready');
  assert.equal(capabilities.history, 'disabled');
  assert.equal(disabled.history, 'disabled');
  assert.deepEqual(
    vector('failures').cases.find((c: { stage: string }) => c.stage === 'discovery'),
    {
      stage: 'discovery',
      case: 'missingHistoryString',
      submit: false,
    },
  );
  for (const parent of [partial, ready]) {
    assert.deepEqual(parent.spec, request.spec);
    assert.equal(parent.metadata.name, request.metadata.name);
    assert.equal(parent.metadata.namespace, request.metadata.namespace);
    assert.equal(parent.status.template.digest, templateDigest);
    const [child] = parent.status.children;
    assert.equal(child.uid, ready.status.children[0].uid);
    assert.equal(child.id, catalog.entries[0].childIDs[0]);
    assert.equal(parent.metadata.uid, ready.metadata.uid);
    assert.equal(parent.status.template.commit, ready.status.template.commit);
    assert(!('executionHistory' in parent.status));
    assert.equal(child.generation === child.observedGeneration, parent === ready);
  }
  assert.deepEqual(
    vector('impact').items.map((item: { assessment: string }) => item.assessment),
    ['Affected', 'Unchanged', 'Unknown'],
  );
});
