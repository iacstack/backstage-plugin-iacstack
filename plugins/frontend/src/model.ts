export interface Group {
  cluster: string;
  namespace: string;
  team: string;
  environment: string;
  entities: string[];
  templates?: string[];
}
export interface Row extends Group {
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
export type Fleet = { groups: (Group & { status: string; rows?: Row[] })[]; observedAt: string };
export type Call = (path: string, body?: unknown) => Promise<unknown>;
export type Attempt = {
  name?: string;
  uid?: string;
  namespace?: string;
  phase?: string;
  result?: string;
  reason?: string;
  executor?: string;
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
export type Detail = {
  snapshot: string;
  row: Row;
  runtime: boolean;
  choices?: Record<string, string[]>;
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
export const key = (s: Row) => [s.cluster, s.namespace, s.name, s.uid].join('/');
export const time = (s?: string) =>
  s
    ? new Date(s).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';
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
