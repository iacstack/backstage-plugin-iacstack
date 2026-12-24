#!/usr/bin/env bash
set -euo pipefail
for f in lab/*.sh scripts/*.sh; do bash -n "$f"; done
node --input-type=module <<'JS'
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const files = ['README.md','ROADMAP.md','AGENTS.md', ...readdirSync('docs', { recursive: true }).filter(f => f.endsWith('.md')).map(f => 'docs/'+f)];
let links = 0;
for (const file of files) {
  // Markdown inline links, excluding fenced code and external URLs; anchors handled by document review.
  const body = readFileSync(file, 'utf8').replace(/^\s*```[\s\S]*?^\s*```/gm, '');
  for (const match of body.matchAll(/\]\(([^\s)]+)\)/g)) {
    const link = match[1].split('#')[0];
    if (!link || /^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//')) continue;
    if (!existsSync(resolve(dirname(file), decodeURIComponent(link)))) throw Error(file + ': missing ' + link);
    links++;
  }
}
console.log('PASS lab shell syntax and local markdown paths: ' + links);
JS
