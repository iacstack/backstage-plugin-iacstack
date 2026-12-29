import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { readFileSync } from 'node:fs';
import { parseChoices, validChoices } from '../plugins/frontend/src/CatalogFields';
import { preferredLanguage, translate } from '../plugins/frontend/src/language';
import { offering, sha256, pathFor } from '../plugins/backend/src/offering';
import { libraries, session } from '../plugins/backend/src/libraries';
import { libraryPreview } from '../plugins/backend/src/catalog';
import type { Repository } from '../plugins/backend/src/scm';

test('portal language prefers explicit choice, then host and browser; untranslated content stays literal', () => {
  assert.equal(preferredLanguage('pt-BR', 'en', 'en-US'), 'pt-BR');
  assert.equal(preferredLanguage('en', 'pt-BR'), 'en');
  assert.equal(preferredLanguage('unknown', 'pt-PT'), 'pt-BR');
  assert.equal(preferredLanguage(null, '', 'pt'), 'pt-BR');
  assert.equal(preferredLanguage(undefined, 'fr'), 'en');
  assert.equal(translate('pt-BR', 'Request infrastructure'), 'Solicitar infraestrutura');
  assert.equal(translate('en', 'Request infrastructure'), 'Request infrastructure');
  assert.equal(translate('pt-BR', '__proto__'), '__proto__');
});

test('lists preserve literal strings, integer zero and boolean false, rejecting invalid defaults and duplicates', () => {
  assert.deepEqual(parseChoices('string', 'T1, T2, 04, false'), ['T1', 'T2', '04', 'false']);
  assert.deepEqual(parseChoices('integer', '-1, 0, 3'), [-1, 0, 3]);
  assert.deepEqual(parseChoices('boolean', 'false, true'), [false, true]);
  assert.ok(validChoices({ type: 'integer', enum: [0, 1], default: 0 }));
  assert.ok(validChoices({ type: 'boolean', enum: [true, false], default: false }));
  assert.ok(!validChoices({ type: 'string', enum: ['T1', 'T2'], default: 'T4' }));
  for (const text of [
    '',
    'T1,',
    'T1, T1',
    'T1, ,T3',
    Array.from({ length: 33 }, (_, i) => 'T' + i).join(','),
  ]) {
    assert.ok(!validChoices({ type: 'string', enum: parseChoices('string', text) }));
  }
  assert.ok(!validChoices({ type: 'integer', enum: parseChoices('integer', '0,1.1') }));
  assert.ok(!validChoices({ type: 'boolean', enum: parseChoices('boolean', 'false,no') }));
});

const read = (p: string) => parse(readFileSync('examples/golden-path-085/' + p, 'utf8'));
function fixture(withDefault: boolean) {
  const config = read('app-config.yaml').iacstack.catalogs;
  const cat = config[0];
  const source = read('offerings/vpc/v1.yaml');
  const entry = {
    ...source,
    id: 'workload',
    title: 'Workload',
    schema: {
      ...source.schema,
      required: ['tier', 'enabled', 'count'],
      properties: {
        tier: {
          type: 'string',
          enum: ['T1', 'T2', 'T3', 'T4'],
          ...(withDefault ? { default: 'T2' } : {}),
        },
        enabled: { type: 'boolean', enum: [true, false], default: true },
        count: { type: 'integer', enum: [0, 1], default: 1 },
      },
    },
  };
  delete entry.outputs;
  const ref = (def: typeof entry) => ({
    version: def.version,
    kind: def.kind,
    id: def.id,
    digest: sha256(stringify(def)),
  });
  const path = {
    ...read('blueprints/web-server/v1.yaml'),
    id: 'service',
    title: 'Service',
    stacks: [
      {
        name: 'worker',
        offering: ref(entry),
        dependsOn: [],
        parameters: { tier: { expose: true }, enabled: { expose: true }, count: { expose: true } },
      },
    ],
  };
  cat.registry.entries = [
    { ...ref(entry), title: entry.title, commit: 'd'.repeat(40) },
    { ...ref(path), title: path.title, commit: 'd'.repeat(40), requires: [ref(entry)] },
  ];
  cat.destinations[0].nativeRuntime.offerings = [ref(entry).digest];
  const actor = session(
    { scopes: [], catalogs: libraries.parse(config) },
    'user:default/squad',
    new Set(['consume']),
    new Set(),
  );
  const repo: Repository = async () => ({
    read: async (p) => stringify(p === pathFor(ref(entry)) ? entry : path),
    revision: async () => 'd'.repeat(40),
    resolveRelease: async () => source.source.revision,
    publish: async () => assert.fail('preview should not publish'),
  });
  return {
    entry,
    preview: async (composed: boolean, values: Record<string, unknown>) =>
      libraryPreview(
        actor,
        {
          catalog: 'platform',
          mode: 'consume',
          service: 'demo',
          ref: ref(composed ? path : entry),
          values: Object.fromEntries(
            Object.entries(values).map(([k, v]) => [
              (composed ? 'worker' : 'instance') + '.' + k,
              v,
            ]),
          ),
        },
        repo,
      ),
  };
}

test('standalone and Golden Path choices are enforced by the native renderer without size mappings', async () => {
  const { entry, preview } = fixture(true);
  assert.ok(offering.safeParse(entry).success);
  entry.schema.properties.tier.default = 'T9';
  assert.ok(!offering.safeParse(entry).success);
  entry.schema.properties.tier.default = 'T2';
  for (const composed of [false, true]) {
    const selected = { tier: 'T4', count: 0, enabled: false };
    const result = await preview(composed, selected);
    assert.ok('files' in result);
    assert.deepEqual(parse(result.files[0].content).spec.inputs, selected);
    const fallback = await preview(composed, {});
    assert.ok('files' in fallback);
    assert.deepEqual(parse(fallback.files[0].content).spec.inputs, {
      tier: 'T2',
      enabled: true,
      count: 1,
    });
    for (const tier of ['t4', 'T5', 4, ['T1', 'T2']])
      await assert.rejects(preview(composed, { tier }));
    await assert.rejects(fixture(false).preview(composed, {}));
  }
});

import { copy, vocabulary } from '../plugins/frontend/src/language';
test('F01/F02 localize configured singular and plural without rewriting wire identifiers', () => {
  assert.equal(copy('pt-BR', 'New offering'), 'Nova capacidade');
  assert.equal(copy('en', 'Offerings'), 'Capabilities');
  const terms = {
    en: { singular: 'Service', plural: 'Services' },
    'pt-BR': { singular: 'Serviço', plural: 'Serviços' },
  };
  assert.equal(copy('en', 'Offering', terms), 'Service');
  assert.equal(copy('pt-BR', 'Offerings', terms), 'Serviços');
  assert.equal(copy('pt-BR', 'offerings/example/v1.yaml', terms), 'offerings/example/v1.yaml');
  assert.equal(vocabulary('en', { en: { singular: '<b>', plural: 'bad' } }).plural, 'Capabilities');
});
