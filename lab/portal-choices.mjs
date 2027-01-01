// End-to-end presentation fixture. All catalog reads and Scaffolder acknowledgements stay in memory.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { libraries, session, describe } from '../plugins/backend/dist/libraries.js';
import { details, libraryPreview, libraryView, search } from '../plugins/backend/dist/catalog.js';
import { sha256, pathFor } from '../plugins/backend/dist/offering.js';

function example() {
  const read = (p) => readFileSync('examples/golden-path-085/' + p, 'utf8');
  const config = parse(read('app-config.yaml')).iacstack.catalogs;
  const catalog = config[0];
  const files = new Map();
  function add(definition, metadata) {
    const raw = stringify({ ...definition, ...metadata });
    const { id, kind, version } = definition;
    const ref = { id, kind, version, digest: sha256(raw) };
    files.set(pathFor(ref), raw);
    const entry = { ...ref, commit: 'd'.repeat(40), ...metadata };
    if (kind === 'Offering') catalog.destinations[0].nativeRuntime.offerings.push(ref.digest);
    else entry.requires = definition.stacks.map((s) => s.offering);
    catalog.registry.entries.push(entry);
    return ref;
  }
  const source = parse(read('offerings/vpc/v1.yaml'));
  for (const [id, title, technology, description] of [
    [
      'workspace',
      'Ambiente de desenvolvimento',
      'cluster',
      'Ambiente isolado com um perfil de capacidade à escolha da squad.',
    ],
    [
      'archive',
      'Arquivo de dados',
      'storage',
      'Armazenamento privado com uma classe de serviço configurável.',
    ],
  ]) {
    const offering = add(
      {
        ...source,
        id,
        outputs: undefined,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['tier'],
          properties: {
            tier: {
              type: 'string',
              title: 'Perfil',
              enum: ['T1', 'T2', 'T3', 'T4'],
              ...(id === 'workspace' ? { default: 'T2' } : {}),
            },
          },
        },
      },
      { title: 'Perfil · ' + title, technology, description },
    );
    add(
      {
        ...parse(read('blueprints/web-server/v1.yaml')),
        id: id + '-path',
        stacks: [{ name: id, offering, dependsOn: [], parameters: { tier: { expose: true } } }],
      },
      { title, technology, description },
    );
  }
  const parsed = libraries.parse(config);
  const actor = (user, mode) =>
    session({ scopes: [], catalogs: parsed }, 'user:default/' + user, new Set([mode]), new Set());
  const repo = async () => ({
    revision: async () => 'd'.repeat(40),
    resolveRelease: async (repository, release) =>
      catalog.registry.bindings.find((b) => b.repository === repository && b.release === release)
        ?.revision,
    read: async (path) => files.get(path) ?? read(path),
  });
  return { repo, catalog, author: actor('designer', 'design'), squad: actor('squad', 'consume') };
}

export async function verifyPortal(browser) {
  const { repo, catalog, author, squad } = example();
  const page = await browser.newPage({ viewport: { width: 1360, height: 800 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(5000);
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
  import {createRoot} from 'react-dom/client';
  import {Portal} from './plugins/frontend/dist/Portal.js';
import {LabNavigation} from './lab/navigation.tsx';
  createRoot(document.getElementById('lab')).render(<LabNavigation>{<Portal area={location.pathname.endsWith("/iacstack") ? "operations" : location.search.slice(1)} call={window.client}/>}</LabNavigation>);
  `,
    },
    jsx: 'automatic',
    write: false,
    bundle: true,
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const css = readFileSync('plugins/frontend/dist/style.css', 'utf8');
  const origin = 'https://portal.invalid/';
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(origin + '?') || r.request().url().startsWith(origin+'host/iacstack?proposal=')
      ? r.fulfill({
          contentType: 'text/html',
          body:
            '<!DOCTYPE html><html lang="en"><style>body{margin:0}' +
            css +
            '</style><body><div id="lab"></div></body></html>',
        })
      : r.request().url() === origin + 'mark.svg'
        ? r.fulfill({
            contentType: 'image/svg+xml',
            body: readFileSync('plugins/frontend/dist/mark.svg'),
          })
        : r.abort(),
  );
  let actor = squad;
  let reviewed;
  let submissions = 0;
  let fleetReads = 0;
  await page.exposeFunction('client', async (path, body) => {
    const url = new URL(path, origin);
    const params = Object.fromEntries(url.searchParams);
    const lib = actor.libraries[0];
    switch (url.pathname) {
      case '/fleet':
        fleetReads++;
        return {
          groups: [],
          areas: actor === squad ? ['operations', 'catalog'] : ['operations', 'studio'],
          catalogs: [describe(lib)],
        };
      case '/libraries/platform/bindings':
        return { bindings: catalog.registry.bindings };
      case '/libraries/platform/search':
        return search(libraryView(lib), params);
      case '/libraries/platform/details':
        return details(libraryView(lib), params, await repo());
      case '/catalog/preview':
        reviewed = await libraryPreview(actor, body, repo);
        return reviewed;
      case '/proposals/local-ack':
        return {state:'merged',url:'https://github.com/example/infra/pull/15',commit:'e'.repeat(40),createdAt:'2026-12-28T17:05:09Z',observedAt:new Date().toISOString(),mergedAt:'2026-12-28T17:05:52Z'};
      case '/golden/task': {
        assert.equal(body.values.stamp, reviewed.stamp);
        const again = await libraryPreview(actor, JSON.parse(body.values.payload), repo);
        assert.equal(again.stamp, reviewed.stamp);
        assert.deepEqual(again.files, reviewed.files);
        submissions++;
        return { id: 'local-ack' };
      }
      default:
        throw Error('Unexpected fixture call ' + path);
    }
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const go = async (area) => {
    actor = area === 'studio' ? author : squad;
    await page.goto(origin + '?' + area);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('article').first().waitFor();
  };
  const capture = async (name) => {
    if (process.env.CAPTURE)
      await page.screenshot({ path: join(process.env.CAPTURE, name + '.png'), fullPage: true });
  };
  const mobile = async (name) => {
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 390) await capture(name + '-mobile');
      const overflow = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.ia-root, .of-catalog, .of-item, .of-section, .of-edit-layout,.of-search,.of-facets,.gp-fields',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      );
      assert.deepEqual(overflow, [], name + ' at ' + width + 'px ' + JSON.stringify(overflow));
    }
    await page.setViewportSize({ width: 1360, height: 800 });
  };
  await go('catalog');
  for (const locale of ['en','pt-BR']) {
    await page.locator('.ia-language select').selectOption(locale);
    const theme=field(locale==='en'?'Appearance':'Aparência');
    for (const choice of ['Light','Dark','Blue','Red']) {
      await theme.selectOption(choice);
      assert.equal(await page.locator('.ia-root').getAttribute('data-appearance'),choice);
      assert.equal(await page.locator('body').getAttribute('data-appearance'),null);
      await capture('theme-'+choice+'-'+locale);
      await mobile('theme-'+choice+'-'+locale);
    }
    await button(locale==='en'?'Reset theme':'Redefinir tema').click();
    assert.equal(await theme.inputValue(),'Blue');
  }
  await button('Filtros').click();
  await mobile('filters');
  await button('Filtros').click();
  await page.mouse.move(0, 0);
  await capture('catalog-pt');
  await button('Solicitar ec2@v1').click();
  await button('Solicitar web-server@v1').waitFor();
  assert.equal(await page.locator('article').count(), 1);
  await button('Voltar ao catálogo').click();
  await button('Solicitar archive@v1').click();
  await field('Nome da instância').fill('teste');
  assert.ok(await button('Revisar arquivos').isDisabled());
  await field('instance.tier').selectOption({ label: 'T1' });
  assert.ok(await button('Revisar arquivos').isEnabled());
  await button('Voltar ao catálogo').click();
  await button('Solicitar workspace-path@v1').click();
  await field('Nome da instância').fill('equipe');
  const choices = field('workspace.tier');
  assert.deepEqual(await choices.locator('option').allTextContents(), [
    'Padrão · T2',
    'T1',
    'T2',
    'T3',
    'T4',
  ]);
  await choices.selectOption({ label: 'T4' });
  await field('Idioma').selectOption('en');
  assert.equal(await field('Instance name').inputValue(), 'equipe');
  assert.equal(await choices.locator('option:checked').innerText(), 'T4');
  await capture('form-en');
  await field('Language').selectOption('pt-BR');
  await mobile('form');
  await capture('form-pt');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('form-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await button('Revisar arquivos').click();
  await button('Enviar para revisão').waitFor();
  await mobile('review');
  await capture('review-pt');
  const yaml = page.locator('.gp-files pre');
  assert.equal(await page.locator('.gp-files details[open]').count(), 0);
  const bytes = await yaml.textContent();
  assert.deepEqual(parse(bytes).spec.inputs, { tier: 'T4' });
  await field('Idioma').selectOption('en');
  assert.equal(await yaml.textContent(), bytes);
  await button('Edit request').click();
  assert.equal(await button('Submit for review').count(), 0);
  await choices.selectOption({ label: 'T3' });
  await button('Preview files').click();
  await button('Submit for review').waitFor();
  assert.deepEqual(parse(await yaml.textContent()).spec.inputs, { tier: 'T3' });
  await field('Language').selectOption('pt-BR');
  await button('Enviar para revisão').click();
  await page.getByRole('dialog', { name: /revisão humana/ }).waitFor();
  await button('Confirmar envio').click();
  await page.locator('a[href="/create/tasks/local-ack"]').waitFor();
  await page.locator('.ia-proposal').getByText('Integrado',{exact:true}).waitFor();
  assert.match(await page.locator('.ia-proposal').innerText(),/PR criado/);
  assert.match(await page.locator('.ia-proposal').innerText(),/sem confirmação/);
  await button('Atualizar estado do Git').click();
  assert.equal(submissions, 1);
  const beforeTracking = fleetReads;
  const {trackingPath} = await import('../plugins/backend/dist/scaffolder.js');
  for (const template of ['golden','instance','environment']) {
    const output = parse(readFileSync('examples/'+template+'.yaml','utf8')).spec.output;
    const link = output.links[0].url.replace('${{ steps.propose.output.trackingPath }}',trackingPath(origin+'host','local-ack'));
    await page.goto(new URL(link,origin).href);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.locator('.ia-proposal').getByText('Integrado',{exact:true}).waitFor();
    assert.match(await page.locator('.ia-proposal').innerText(),/sem confirmação/);
  }
  assert.equal(fleetReads,beforeTracking);
  assert.equal(submissions,1);
  console.log('PASS D01 three mounted template links, no fleet read or resubmission');
  await go('studio');
  await button('Editar web-server@v1').click();
  await page.locator('.of-graph>svg path').nth(4).waitFor();
  await page.locator('.of-graph button').nth(1).click();
  await mobile('flow');
  await capture('flow-pt');
  await button('Voltar ao catálogo').click();
  await button('Nova capacidade').click();
  await field('Nome do campo').fill('service_plan');
  await button('Adicionar entrada').click();
  await field('Limitar a uma lista de opções').check();
  const newList = field('Valores permitidos separados por vírgula');
  await newList.fill('Dev, QA, Prod');
  await field('service_plan padrão').selectOption({ label: 'QA' });
  await newList.fill('Dev, Prod');
  assert.equal(await field('service_plan padrão').inputValue(), '');
  await field('Limitar a uma lista de opções').uncheck();
  assert.equal(await field('service_plan padrão').evaluate((el) => el.tagName), 'INPUT');
  await button('Voltar ao catálogo').click();
  await button('Editar workspace@v1').click();
  await page.locator('.of-prop summary').first().click();
  const input = field('Valores permitidos separados por vírgula');
  await capture('choices-pt');
  await input.fill('a, a');
  assert.ok(await button('Revisar arquivos').isDisabled());
  await input.fill('D1, X2, Z9');
  await field('tier padrão').selectOption({ label: 'Z9' });
  await field('Idioma').selectOption('en');
  assert.equal(await field('Allowed values · comma separated').inputValue(), 'D1, X2, Z9');
  await field('Language').selectOption('pt-BR');
  await mobile('editor');
  await capture('editor-pt');
  await button('Revisar arquivos').click();
  await button('Enviar para revisão').waitFor();
  const property = parse(await yaml.textContent()).schema.properties.tier;
  assert.deepEqual(property.enum, ['D1', 'X2', 'Z9']);
  assert.equal(property.default, 'Z9');
  assert.equal(submissions, 1);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    'PASS locale switch, persisted preference, mobile views, authored choices, matching YAML and simulated submission',
  );
}
