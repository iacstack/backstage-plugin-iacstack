export interface Group {
  mine?: boolean;
  golden?: import('./GoldenPaths.js').Offer;
  cluster: string;
  namespace: string;
  team: string;
  environment: string;
  entities: string[];
  templates?: string[];
}
// Preserve a Backstage base path such as /developer/iacstack.
export function taskLink(id: string) {
  const path = typeof window === 'undefined' ? '' : window.location.pathname;
  const match = /^(\/[^/].*)?\/iacstack\/?$/.exec(path);
  return (match?.[1] ?? '') + '/create/tasks/' + encodeURIComponent(id);
}
export interface Row extends Group {
  requestId?: string;
  squad?: string;
  risk?: string;
  controls?: Record<string, string>;
  detail?: boolean;
  name: string;
  uid: string;
  mode: string;
  state: string;
  reason?: string;
  workflow?: string;
  workflowName?: string;
  policy: string;
  policyReason?: string;
  current?: boolean;
  since?: string;
  lastCheck?: string;
  lastSuccess?: string;
  condition?: string;
  approval?: string;
  deadline?: string;
  drift: string;
  service?: string;
  dependencies?: string[];
  unresolved?: boolean;
  generation: number;
}
export const areaNames = {
  operations: 'Operations',
  studio: 'Golden Path Studio',
  catalog: 'Infrastructure Catalog',
  review: 'Change Review',
  myRequests: 'My Requests',
} as const;
export type Area = keyof typeof areaNames;
export type Library = {
  owner?: string;
  catalogName?: string;
  id: string;
  mode: 'design' | 'consume';
  repository?: string;
  branch?: string;
  contextKeys?: string[];
  destinations?: {
    delivery?: string;
    id: string;
    cluster: string;
    namespace: string;
    root: string;
    repository: string;
    branch: string;
  }[];
};
export type Fleet = {
  area?: Area;
  catalogs?: Library[];
  platforms?: { cluster: string; namespace: string }[];
  areas?: Area[];
  groups: (Group & { status: string; rows?: Row[] })[];
  observedAt: string;
};
export type Call = (path: string, body?: unknown, signal?: AbortSignal) => Promise<unknown>;
export type Attempt = {
  name?: string;
  uid?: string;
  namespace?: string;
  phase?: string;
  result?: string;
  reason?: string;
  executor?: string;
  closure?: string;
  observationEnded?: string;
  trigger?: string;
  started?: string;
  scheduled?: string;
  finished?: string;
  sequence?: number;
  attempt?: number;
  approval?: string;
  policy?: string;
  claim?: boolean;
  grant?: boolean;
  revision?: string;
  request?: string;
  unavailable?: boolean;
};
export type RetryRecord = {
  name: string;
  uid: string;
  previousUID: string;
  phase: string;
  reason?: string;
  workflow?: string;
  workflowUID?: string;
  sequence?: number;
  attempt?: number;
};
export type Retry = {
  state: string;
  reason?: string;
  eligible?: boolean;
  previous?: {
    workflow: string;
    workflowUID: string;
    sequence: number;
    attempt: number;
    intentHash: string;
    binding: string;
  };
  record?: RetryRecord;
};
type Publication = {
  state: string;
  declared: string[];
  values?: Record<string, unknown>;
  source?: { workflowUID: string; sequence: number; generation: number; observedAt: string };
};
export type Detail = {
  publications?: { outputs?: Publication; executionData?: Publication };
  canCheck?: boolean;
  trace?: boolean;
  policyReport?: boolean;
  retry?: Retry;
  snapshot: string;
  row: Row;
  runtime: boolean;
  capabilities?: {
    engine?: string;
    alias: string;
    claim: string;
    managed?: boolean;
    reviewDigest: boolean;
    check: boolean;
    retry: boolean;
  };
  choices?: Record<string, unknown[]>;
  canReconcile: boolean;
  canDecide: boolean;
  managed: boolean;
  attempt?: Attempt;
  requests: boolean;
  history: boolean;
  lifecycle?: string;
  source?: { repository: string; path: string; version?: string };
  slot?: {
    uid: string;
    sequence: number;
    version: string;
    state: string;
    last?: { workflow?: string; sequence: number; acceptedAt?: string };
  };
};
export type Step = {
  id: string;
  name: string;
  phase: string;
  type: string;
  started?: string;
  finished?: string;
  logs: boolean;
  artifacts?: string[];
};
export type Review = {
  verified?: boolean;
  content: string;
  planID: string;
  gate: string;
  workflow: string;
  receipt: string;
  required: string[];
  expires: string;
};
export type Records = {
  partial: boolean;
  requests: {
    kind?: 'Check';
    uid: string;
    name: string;
    phase: string;
    reason?: string;
    created?: string;
    accepted?: string;
    started?: string;
    finished?: string;
    workflow?: { namespace?: string; uid?: string; name?: string };
    sequence?: number;
    attempt?: number;
  }[];
  decisions?: { name: string; decision: string; submitted: string; workflow: string }[];
};
export function retained(attempts: Attempt[], records?: Records) {
  const matches = (a: Attempt, r: Records['requests'][number]) =>
    !!a.uid &&
    a.uid === r.workflow?.uid &&
    a.namespace === r.workflow.namespace &&
    a.name === r.workflow.name;
  const history = attempts.slice();
  for (const r of records?.requests ?? []) {
    if (
      r.kind !== 'Check' &&
      r.workflow?.uid &&
      r.workflow.namespace &&
      r.workflow.name &&
      r.accepted &&
      !history.some((a) => matches(a, r))
    ) {
      history.push({ ...r.workflow, unavailable: true });
    }
  }
  return history.map((a) => {
    const r = records?.requests.find((item) => matches(a, item));
    return {
      ...a,
      sequence: a.sequence ?? r?.sequence,
      attempt: a.attempt ?? r?.attempt,
      request: a.request ?? r?.name,
      started: a.started ?? r?.started,
      finished: a.finished ?? r?.finished,
      result: a.result ?? (r?.finished ? r.phase : undefined),
      reason: a.reason ?? r?.reason,
      approval: a.approval ?? records?.decisions?.find((d) => d.workflow === a.uid)?.decision,
    };
  });
}
export const key = (s: Row) => [s.cluster, s.namespace, s.name, s.uid].join('/');
export function driftLabel(row: Pick<Row, 'mode' | 'drift' | 'current' | 'state'>) {
  // Only the applicability of continuous monitoring is inferred here.
  if (
    row.drift === 'Unknown' &&
    row.mode === 'OnDemand' &&
    row.current === true &&
    row.state !== 'unknown'
  )
    return 'N/A';
  return row.drift || 'Unknown';
}
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(language: string) {
  const format = formatters.get(language);
  if (format) return format;
  let locale;
  try {
    locale = Intl.getCanonicalLocales(language)[0];
  } catch {
    locale = 'en-US';
  }
  const next = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  formatters.set(language, next);
  return next;
}
export function time(
  s?: string,
  language = typeof document === 'undefined' ? 'en-US' : document.documentElement.lang || 'en-US',
) {
  const value = s ? Date.parse(s) : NaN;
  return Number.isFinite(value) ? formatter(language).format(value) : '—';
}
export function span(a?: string, b?: string) {
  return a && b && Date.parse(b) >= Date.parse(a)
    ? Math.round((Date.parse(b) - Date.parse(a)) / 1000) + 's'
    : '—';
}
export function topology(rows: Row[], selected: Row) {
  const nodes = new Map(
    rows
      .filter((r) => r.cluster === selected.cluster && r.namespace === selected.namespace)
      .map((r) => [r.name, r]),
  );
  const links = new Map<string, Set<string>>();
  for (const r of nodes.values()) links.set(r.name, new Set());
  for (const r of nodes.values())
    for (const p of r.dependencies ?? []) {
      if (nodes.has(p)) {
        links.get(p)?.add(r.name);
        links.get(r.name)?.add(p);
      }
    }
  const connected = new Set([selected.name]);
  for (const name of connected) for (const n of links.get(name) ?? []) connected.add(n);
  const rest = [...nodes.values()].filter((r) => connected.has(r.name));
  const layers: Row[][] = [];
  let cycle = false;
  while (rest.length) {
    const names = new Set(rest.map((r) => r.name));
    const layer = rest.filter((r) => !r.dependencies?.some((d) => names.has(d)));
    if (!layer.length) {
      cycle = true;
      layers.push(rest);
      break;
    }
    layers.push(layer);
    for (const item of layer) rest.splice(rest.indexOf(item), 1);
  }
  return { layers, cycle };
}
export function scopeView(groups: Fleet['groups'], entity?: string, all = false) {
  const authorized = groups.filter((g) => !entity || g.entities.includes(entity));
  const own = authorized.filter((g) => g.mine);
  return { groups: all || !own.length ? authorized : own, mapped: own.length > 0 };
}
export function health(groups: Fleet['groups']) {
  const map = new Map<string, Fleet['groups']>();
  for (const g of groups) {
    const bucket = map.get(g.cluster) ?? [];
    bucket.push(g);
    map.set(g.cluster, bucket);
  }
  return Array.from(map, ([cluster, scopes]) => ({
    cluster,
    scopes,
    status: scopes.every((s) => s.status === scopes[0].status) ? scopes[0].status : 'Partial',
  }));
}
export function diagnosis(row: Row, t: (s: string) => string = (s) => s) {
  const drift = 'Drift ' + driftLabel(row);
  const localized = t('Drift') + ' ' + t(driftLabel(row));
  const normalize = (s: string) => s.replace(/[ _-]/g, '').toLowerCase();
  return !row.reason || normalize(row.reason) === normalize(drift)
    ? localized
    : row.reason + ' · ' + localized;
}
export function downstream(rows: Row[], selected: Row, partial = false) {
  const scope = rows.filter(
    (r) => r.cluster === selected.cluster && r.namespace === selected.namespace,
  );
  const visible = new Set(scope.map((r) => r.name));
  const reverse = new Map<string, Row[]>();
  for (const r of scope) {
    if (!r.dependencies || r.unresolved) partial = true;
    for (const parent of r.dependencies ?? []) {
      if (!visible.has(parent)) {
        partial = true;
        continue;
      }
      const children = reverse.get(parent) ?? [];
      children.push(r);
      reverse.set(parent, children);
    }
  }
  const seen = new Set([selected.name]),
    result = [];
  for (const name of seen)
    for (const r of reverse.get(name) ?? []) {
      if (seen.has(r.name)) continue;
      seen.add(r.name);
      const known = r.current === true && r.state !== 'unknown';
      const blocked =
        known && ['pending', 'blocked'].includes(r.state) && r.reason === 'DependencyBlocked';
      // The reason is not an attribution to a specific parent.
      result.push({ row: r, direct: name === selected.name, blocked, known });
    }
  return { result, partial, cycle: topology(scope, selected).cycle };
}
export function technical(s: Step) {
  return (
    ['Steps', 'StepGroup', 'TaskGroup', 'DAG', 'Retry'].includes(s.type) &&
    !['Failed', 'Error'].includes(s.phase)
  );
}
// A single hunk stays linear even for two unrelated, maximum-size definitions.
export function versionDiff(before: string, after: string) {
  const lines = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const oldLines = lines(before);
  const newLines = lines(after);
  const limit = Math.min(oldLines.length, newLines.length);
  let start = 0;
  while (start < limit && oldLines[start] === newLines[start]) start++;
  if (start === oldLines.length && start === newLines.length) return 'No line changes';
  let end = 0;
  while (
    start + end < limit &&
    oldLines[oldLines.length - end - 1] === newLines[newLines.length - end - 1]
  )
    end++;
  const removed = oldLines.slice(start, oldLines.length - end);
  const added = newLines.slice(start, newLines.length - end);
  return [
    `@@ -${start + Number(removed.length > 0)},${removed.length} +${start + Number(added.length > 0)},${added.length} @@`,
    ...removed.map((line) => '-' + line),
    ...added.map((line) => '+' + line),
  ].join('\n');
}
