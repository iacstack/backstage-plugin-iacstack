import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import type { Receipt } from './scm-transport';

// Render the actual local diff of the files observed at the provider boundary.
// No remote Git mutation, browser navigation to GitHub or synthetic PR screenshot.
export async function captureDiff(page: Page, dir: string, out: string, receipt: Receipt) {
  assert.equal(receipt.base, 'lab-gitops-v1');
  const revision = execFileSync('git', ['rev-parse', 'origin/' + receipt.base], {
    encoding: 'utf8',
  }).trim();
  assert.equal(revision, 'fb0aeeae07c927a66f3c948d83dcf71e348a285d');
  const files = receipt.files.map((f) => f.path).sort();
  assert.equal(
    execFileSync('git', ['ls-tree', '-r', '--name-only', revision, '--', ...files], {
      encoding: 'utf8',
    }),
    '',
  );
  const cwd = join(dir, 'proposal');
  mkdirSync(join(cwd, 'empty'), { recursive: true });
  const diff = spawnSync(
    'git',
    [
      '-c',
      'core.autocrlf=false',
      'diff',
      '--no-index',
      '--no-ext-diff',
      '--no-color',
      '--',
      'empty',
      'infra',
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(diff.status, 1);
  const patch = diff.stdout.replaceAll('\r', '');
  writeFileSync(join(dir, 'changes.diff'), patch);
  const blocks = patch.split(/^diff --git /m).slice(1);
  assert.equal(blocks.length, 4);
  const changes = blocks.map((block) => {
    const path = block.match(/^\+\+\+ b\/(.+)$/m)?.[1];
    const lines = block
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'));
    assert.ok(path && files.includes(path));
    assert.equal(
      lines.map((line) => line.slice(1)).join('\n') + '\n',
      receipt.files.find((f) => f.path === path)!.content,
    );
    return { path, lines };
  });
  const view = await page.context().browser()!.newPage();
  await view.setViewportSize({ width: 1500, height: 980 });
  await view.setContent(
    '<!doctype html><style>body{margin:0;background:#f2f6fd;color:#122a4e;font:17px Segoe UI, sans-serif}main{padding:38px 46px}strong{font-weight:650;color:#004ee3;letter-spacing:1px}h1{font-size:32px;margin:8px 0}aside{background:#fff;border-left:4px solid #1459ef;padding:15px 21px;margin:21px 0}section{display:grid;grid-template-columns:1fr 1fr;gap:16px}article{background:white;border:1px solid #cad8ed;border-radius:10px;overflow:hidden;min-width:0}h3{font:600 15px Consolas,monospace;margin:0;padding:16px}pre{margin:0;padding:15px;background:#e1f7ee;color:#0b4738;font:14px/1.5 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}</style><main><strong>LOCAL GIT DIFF &nbsp; / &nbsp; SIMULATED GITHUB TRANSPORT</strong><h1>Commerce · orders</h1>iacstack/backstage-plugin-iacstack &nbsp; · &nbsp; No remote PR or merge<aside></aside><section></section></main>',
  );
  await view.evaluate(
    ({ changes, head, base, revision }) => {
      document.querySelector('aside')!.textContent =
        head +
        ' → ' +
        base +
        ' @ ' +
        revision.slice(0, 12) +
        '     ·     ' +
        changes.length +
        ' new files     ·     +' +
        changes.reduce((n, f) => n + f.lines.length, 0) +
        ' lines';
      for (const f of changes) {
        const card = document.createElement('article');
        const title = document.createElement('h3'),
          code = document.createElement('pre');
        title.textContent = f.path + '    +' + f.lines.length;
        code.textContent = f.lines.join('\n');
        card.append(title, code);
        document.querySelector('section')!.append(card);
      }
    },
    { changes, head: receipt.head, base: receipt.base, revision },
  );
  await view.screenshot({ path: join(out, 'diff.png'), fullPage: true });
  await view.close();
}
