import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const [tag, directory] = process.argv.slice(2);
assert.match(tag, /^v\d+\.\d+\.\d+$/);
mkdirSync(directory, { recursive: true });
assert.equal(readdirSync(directory).length, 0);
const hashes = [];
for (const kind of ['frontend', 'backend']) {
  const root = 'plugins/' + kind;
  const manifest = JSON.parse(readFileSync(root + '/package.json', 'utf8'));
  const name = '@iacstack/backstage-plugin-iacstack' + (kind === 'backend' ? '-backend' : '');
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, tag.slice(1));
  assert.equal(manifest.license, 'Apache-2.0');
  const [result] = JSON.parse(
    execFileSync(
      process.execPath,
      [
        process.env.npm_execpath,
        'pack',
        '--workspace',
        root,
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        directory,
      ],
      { encoding: 'utf8' },
    ),
  );
  const filename = name.slice(1).replace('/', '-') + '-' + manifest.version + '.tgz';
  assert.equal(result.filename, filename);
  const archive = join(directory, filename);
  const files = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
    .trimEnd()
    .split(/\r?\n/);
  const expected = [
    'package.json',
    'LICENSE',
    'NOTICE',
    ...readdirSync(root + '/dist').map((f) => 'dist/' + f),
  ];
  assert.deepEqual(files.sort(), expected.map((f) => 'package/' + f).sort());
  for (const extra of [
    'dist/index.js',
    'dist/index.d.ts',
    ...(kind === 'frontend'
      ? ['dist/style.css', 'dist/mark.svg']
      : ['dist/scaffolder.js', 'dist/scaffolder.d.ts']),
  ])
    assert.ok(expected.includes(extra));
  for (const file of expected) {
    assert.match(
      file,
      /^(?:package\.json|LICENSE|NOTICE|dist\/[a-zA-Z0-9-]+\.(?:js|d\.ts|css|svg))$/,
    );
    const data = execFileSync('tar', ['-xOzf', archive, 'package/' + file]);
    const source = file === 'LICENSE' || file === 'NOTICE' ? file : root + '/' + file;
    assert.ok(data.equals(readFileSync(source)), file + ' differs from the build');
  }
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  hashes.push(digest + '  ' + filename);
  console.log(kind, expected.length, 'verified members', digest);
}
assert.equal(readdirSync(directory).length, 2);
writeFileSync(join(directory, 'SHA256SUMS'), hashes.sort().join('\n') + '\n', { flag: 'wx' });
