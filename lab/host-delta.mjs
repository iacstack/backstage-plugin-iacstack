// Offline comparison of two Yarn 4 captures from the same clean generated host.
// No package manager invocation, lock edits, allowlists, or support verdict.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function lines(file) {
  const text = readFileSync(file, 'utf8').trim();
  assert(text, 'Missing or empty Yarn capture');
  return text.split(/\r?\n/);
}

function capture(prefix) {
  const peers = new Map();
  let frontend = false,
    backend = false;
  for (const line of lines(prefix + '.peers')) {
    const match = /^(p[0-9a-f]{6}) → ([✓✘]) (.+)$/.exec(line);
    assert(match, 'Unrecognized Yarn peer record');
    const [, id, status, edge] = match;
    frontend ||= edge.includes('@iacstack/backstage-plugin-iacstack@');
    backend ||= edge.includes('@iacstack/backstage-plugin-iacstack-backend@');
    if (status === '✘') peers.set(id, edge);
  }
  function audit(scope) {
    const findings = new Map();
    const severity = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, deprecated: 0 };
    for (const line of lines(prefix + '.' + scope)) {
      const { value, children: c } = JSON.parse(line);
      assert(typeof value === 'string' && c?.ID && Array.isArray(c['Tree Versions']));
      const level = String(c.ID).endsWith(' (deprecation)') ? 'deprecated' : c.Severity;
      assert(Object.hasOwn(severity, level) && (level === 'deprecated' || c.URL));
      const key = JSON.stringify([value, c.ID, c.URL, level, c['Tree Versions'].slice().sort()]);
      assert(!findings.has(key), 'Duplicate Yarn audit record');
      findings.set(key, {
        name: value,
        id: c.ID,
        severity: level,
        versions: c['Tree Versions'],
        url: c.URL,
      });
      severity[level]++;
    }
    return { severity, findings };
  }
  return { frontend, backend, peers, prod: audit('prod'), all: audit('all') };
}

function difference(a, b) {
  return [...a]
    .filter(([k]) => !b.has(k))
    .map(([key, value]) => (typeof value === 'string' ? { id: key, edge: value } : value));
}

const [, , baseline, installed] = process.argv;
assert(baseline && installed && baseline !== installed, 'Use node lab/host-delta.mjs BEFORE AFTER');
const before = capture(baseline),
  after = capture(installed);
assert(
  !before.frontend && !before.backend && after.frontend && after.backend,
  'Expected a clean control and the installed pair',
);
function comparison(scope) {
  const a = before[scope],
    b = after[scope];
  return {
    before: a.severity,
    after: b.severity,
    added: difference(b.findings, a.findings),
    removed: difference(a.findings, b.findings),
  };
}
const blocked = [before, after].some(
  (c) => c.peers.size || [c.prod, c.all].some((a) => a.severity.critical || a.severity.high),
);
console.log(
  JSON.stringify(
    {
      peers: {
        before: before.peers.size,
        after: after.peers.size,
        added: difference(after.peers, before.peers),
        removed: difference(before.peers, after.peers),
      },
      production: comparison('prod'),
      full: comparison('all'),
      blocked,
    },
    null,
    2,
  ),
);
if (blocked) process.exitCode = 1;
