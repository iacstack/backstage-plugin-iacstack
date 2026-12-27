import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Database,
  GitPullRequest,
  RefreshCw,
  Network,
  Plus,
  Server,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { Call, Group } from './model.js';
import { versionDiff } from './model.js';
import { useRead } from './Portal.js';
import { OfferingCatalog } from './OfferingCatalog.js';

type Value = string | number | boolean;
type Field = {
  key: string;
  type: 'choice' | 'integer' | 'boolean' | 'secretRef';
  choices: Value[];
};
const kinds = {
  network: ['Network', Network],
  ec2: ['EC2', Server],
  database: ['RDS', Database],
  ansible: ['Ansible', Terminal],
} as const;
type Kind = keyof typeof kinds;
type Part = { name: string; type: Kind; dependsOn: string[] };
type Node = Part & { parameters: Record<string, { fixed: Value } | { expose: true }> };
type Type = { type: Kind; fields: Field[] };
type Form = { stacks: Part[]; fields: Field[] };
type Preview = {
  digest?: string;
  previous?: { path: string; content: string };
  files: { name: string; path: string; content: string }[];
  destination: string;
  stamp: string;
};
export type Offer = {
  registry?: boolean;
  unavailable?: string;
  mode: 'design' | 'consume';
  repository: string;
  branch: string;
  types?: Type[];
  published?: { name: string; version: string }[];
};
type Destination = Group & { golden: Offer };
const valid = (v: string) => /^[a-z0-9](?:[a-z0-9-]{0,24}[a-z0-9])?$/.test(v);
function layers(nodes: Part[]) {
  const remaining = new Set(nodes.map((n) => n.name)),
    columns: Part[][] = [];
  while (remaining.size) {
    const next = nodes.filter(
      (n) => remaining.has(n.name) && n.dependsOn.every((dep) => !remaining.has(dep)),
    );
    if (!next.length) return;
    columns.push(next);
    next.forEach((n) => remaining.delete(n.name));
  }
  return columns;
}
function Graph({
  nodes,
  selected,
  select,
}: {
  nodes: Part[];
  selected?: number;
  select?: (n: number) => void;
}) {
  const columns = layers(nodes);
  if (!columns) return <p role="alert">Dependency cycle. Remove a dependency before previewing.</p>;
  return (
    <div className="gp-graph" aria-label="Deployment order">
      {columns.map((layer, index) => (
        <div key={index} className="gp-layer">
          <small>Stage {index + 1}</small>
          {layer.map((n) => {
            const [title, Icon] = kinds[n.type];
            const content = (
              <>
                <span>
                  <Icon /> {title}
                </span>
                <strong>{n.name}</strong>
                <small>
                  {n.dependsOn.length ? 'After ' + n.dependsOn.join(', ') : 'No dependencies'}
                </small>
              </>
            );
            return select ? (
              <button
                key={n.name}
                className={nodes.indexOf(n) === selected ? 'selected' : ''}
                onClick={() => select(nodes.indexOf(n))}
              >
                {content}
              </button>
            ) : (
              <div className="gp-node" key={n.name}>
                {content}
              </div>
            );
          })}
          {index < columns.length - 1 && <ArrowRight className="gp-next" />}
        </div>
      ))}
    </div>
  );
}
function Choice({
  field: f,
  value,
  change,
}: {
  field: Field;
  value?: Value;
  change: (v: Value) => void;
}) {
  return (
    <label>
      {f.key} · {f.type === 'secretRef' ? 'Secret reference' : f.type}
      <select
        aria-label={f.key}
        value={value === undefined ? '' : String(f.choices.indexOf(value))}
        onChange={(e) => change(f.choices[Number(e.target.value)])}
      >
        <option disabled value="">
          Select…
        </option>
        {f.choices.map((v, i) => (
          <option key={i} value={i}>
            {String(v)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Review({
  call,
  payload,
  enabled,
}: {
  call: Call;
  payload: { mode: 'design' | 'consume' } & Record<string, unknown>;
  enabled: boolean;
}) {
  const key = JSON.stringify(payload);
  const [view, set] = useState<{ key: string; preview: Preview }>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [task, done] = useState<{ id: string; key: string }>();
  const lock = useRef(false);
  const preview = view?.key === key ? view.preview : undefined;
  const submitted = task?.key === key;
  useEffect(() => {
    if (view && view.key !== key) set(undefined);
  }, [key, view]);
  async function run(submit: boolean) {
    if (lock.current || !enabled || submitted) return;
    if (
      submit &&
      (!preview ||
        !window.confirm(
          'Open a PR or MR for human review in ' +
            preview.destination +
            '?\n' +
            preview.files.map((f) => f.path).join('\n'),
        ))
    )
      return;
    lock.current = true;
    wait(true);
    fail('');
    try {
      if (!submit) {
        set({
          key,
          preview: (await call(
            ('definition' in payload &&
              ['portal.iacstack.io/v1alpha2', 'portal.iacstack.io/v1alpha3'].includes(
                (payload.definition as { apiVersion: string }).apiVersion,
              )) ||
              'ref' in payload
              ? 'catalog/preview'
              : 'golden/preview',
            payload,
          )) as Preview,
        });
      } else if (preview) {
        const result = (await call('golden/task', {
          templateRef: 'template:default/iacstack-golden',
          values: { payload: key, stamp: preview.stamp },
        })) as { id?: string };
        if (!result.id || !/^[a-zA-Z0-9_-]{1,128}$/.test(result.id))
          throw Error('Task unconfirmed');
        done({ id: result.id, key });
      }
    } catch {
      if (!submit) set(undefined);
      fail(
        submit
          ? 'Submission unconfirmed. Check Scaffolder tasks and Git before submitting again.'
          : 'Preview unavailable. Check inputs, scope, runtime and the published revision.',
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <section className="gp-review">
      {!preview && !submitted && (
        <button className="primary" disabled={!enabled || busy} onClick={() => run(false)}>
          Preview files <ArrowRight />
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {preview && enabled && (
        <>
          <div className="ia-line gp-review-heading">
            <h3>
              {payload.mode === 'design'
                ? (payload.definition as { kind: string }).kind === 'Offering'
                  ? 'Review offering'
                  : 'Review blueprint'
                : 'Review infrastructure request'}{' '}
              · {preview.files.length} {preview.files.length === 1 ? 'file' : 'files'}
            </h3>
            {!submitted && (
              <button disabled={busy} onClick={() => run(false)}>
                <RefreshCw /> Regenerate preview
              </button>
            )}
          </div>
          <p>{preview.destination} · Git review required · No direct apply</p>
          {preview.digest && (
            <p>
              Definition SHA-256 <code>{preview.digest}</code>
            </p>
          )}
          {preview.previous && (
            <details>
              <summary>Compare with {preview.previous.path}</summary>
              <h4>Changed lines</h4>
              <pre>{versionDiff(preview.previous.content, preview.files[0].content)}</pre>
              <h4>Published definition</h4>
              <pre>{preview.previous.content}</pre>
            </details>
          )}
          <div className="gp-files">
            {preview.files.map((f) => (
              <details key={f.path} open>
                <summary>{f.path}</summary>
                <pre>{f.content}</pre>
              </details>
            ))}
          </div>
          {!submitted && (
            <button disabled={busy} className="primary" onClick={() => run(true)}>
              <GitPullRequest />
              Submit for review
            </button>
          )}
        </>
      )}
      {task && (
        <p role="status">
          {submitted ? 'Submitted to Scaffolder.' : 'Previous submission.'}{' '}
          <a href={'/create/tasks/' + task.id}>
            Track task and review PR or MR <ArrowRight />
          </a>
        </p>
      )}
    </section>
  );
}
function Builder({ g, call }: { g: Destination; call: Call }) {
  const types = g.golden.types ?? [];
  const [name, setName] = useState(''),
    [version, setVersion] = useState('v1'),
    [nodes, setNodes] = useState<Node[]>([]),
    [index, select] = useState(0);
  const node = nodes[index],
    fields = types.find((t) => t.type === node?.type)?.fields ?? [];
  function add(t: Type) {
    const base = t.type === 'database' ? 'rds' : t.type;
    let unique = base as string,
      i = 2;
    while (nodes.some((n) => n.name === unique)) unique = base + '-' + i++;
    const parameters = Object.fromEntries(t.fields.map((f) => [f.key, { fixed: f.choices[0] }]));
    select(nodes.length);
    setNodes([...nodes, { type: t.type, name: unique, dependsOn: [], parameters }]);
  }
  function update(changes: Partial<Node>) {
    setNodes(nodes.map((n, i) => (i === index ? { ...n, ...changes } : n)));
  }
  const ready =
    valid(name) && /^v[1-9][0-9]{0,5}$/.test(version) && nodes.length > 0 && !!layers(nodes);
  const payload = {
    mode: 'design' as const,
    cluster: g.cluster,
    namespace: g.namespace,
    definition: {
      apiVersion: 'portal.iacstack.io/v1alpha1',
      kind: 'GoldenPath',
      name,
      version,
      stacks: nodes,
    },
  };
  return (
    <>
      <h3>Blueprint builder</h3>
      <p>
        Compose approved stack types. Fixed values stay in the blueprint. Expose only the choices a
        squad needs.
      </p>
      <div className="gp-fields">
        <label>
          Blueprint name
          <input
            placeholder="commerce"
            value={name}
            maxLength={26}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Version
          <input value={version} maxLength={7} onChange={(e) => setVersion(e.target.value)} />
        </label>
      </div>
      <h4>Add a stack</h4>
      <div className="ia-line">
        {types.map((t) => (
          <button disabled={nodes.length >= 12} key={t.type} onClick={() => add(t)}>
            <Plus />
            {kinds[t.type][0]}
          </button>
        ))}
      </div>
      {!nodes.length ? (
        <p>Choose a stack type to start.</p>
      ) : (
        <>
          <Graph nodes={nodes} selected={index} select={select} />
          <div className="gp-edit">
            <div className="ia-line">
              <h4>
                {kinds[node.type][0]} · {node.name}
              </h4>
              <button
                onClick={() => {
                  setNodes(
                    nodes
                      .filter((n) => n !== node)
                      .map((n) => ({
                        ...n,
                        dependsOn: n.dependsOn.filter((d) => d !== node.name),
                      })),
                  );
                  select(0);
                }}
              >
                <Trash2 /> Remove stack
              </button>
            </div>
            <Rename
              key={node.name}
              name={node.name}
              nodes={nodes}
              rename={(next) =>
                setNodes(
                  nodes.map((n) => ({
                    ...n,
                    name: n === node ? next : n.name,
                    dependsOn: n.dependsOn.map((d) => (d === node.name ? next : d)),
                  })),
                )
              }
            />
            <h4>Depends on</h4>
            {nodes.length === 1 ? (
              <p>Add another stack to define a dependency.</p>
            ) : (
              nodes
                .filter((n) => n !== node)
                .map((n) => (
                  <label key={n.name}>
                    <input
                      type="checkbox"
                      checked={node.dependsOn.includes(n.name)}
                      onChange={(e) =>
                        update({
                          dependsOn: e.target.checked
                            ? [...node.dependsOn, n.name]
                            : node.dependsOn.filter((d) => d !== n.name),
                        })
                      }
                    />
                    {n.name}
                  </label>
                ))
            )}
            {fields.length > 0 && <h4>Parameters</h4>}
            {fields.map((f) => {
              const p = node.parameters[f.key];
              const write = (v: Node['parameters'][string]) =>
                update({ parameters: { ...node.parameters, [f.key]: v } });
              return (
                <div className="gp-field" key={f.key}>
                  {'fixed' in p ? (
                    <Choice field={f} value={p.fixed} change={(fixed) => write({ fixed })} />
                  ) : (
                    <b>
                      {f.key} · {f.type}
                    </b>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      aria-label={'Expose ' + f.key}
                      checked={'expose' in p}
                      onChange={(e) =>
                        write(e.target.checked ? { expose: true } : { fixed: f.choices[0] })
                      }
                    />
                    Squad chooses
                  </label>
                </div>
              );
            })}
          </div>
        </>
      )}
      {!ready && nodes.length > 0 && (
        <p>
          Use a unique lowercase name of up to 26 characters, a version such as v1 and an acyclic
          graph.
        </p>
      )}
      <Review {...{ call, payload, enabled: ready }} />
    </>
  );
}
function Rename({
  name,
  nodes,
  rename,
}: {
  name: string;
  nodes: Node[];
  rename: (next: string) => void;
}) {
  const [draft, edit] = useState(name);
  return (
    <div className="ia-line">
      <label>
        Stack name
        <input maxLength={26} value={draft} onChange={(e) => edit(e.target.value)} />
      </label>
      <button
        disabled={!valid(draft) || nodes.some((n) => n.name === draft)}
        onClick={() => rename(draft)}
      >
        Rename
      </button>
      {draft !== name && <small>Click Rename to update the graph and references.</small>}
    </div>
  );
}
function Request({ g, call }: { g: Destination; call: Call }) {
  const paths = g.golden.published ?? [];
  const [ref, select] = useState(''),
    [service, edit] = useState(''),
    [values, set] = useState<Record<string, Value>>({});
  const item = paths.find((p) => p.name + '/' + p.version === ref);
  const { data, error } = useRead<Form>(
    call,
    item
      ? 'golden/' +
          g.cluster +
          '/' +
          g.namespace +
          '?name=' +
          item.name +
          '&version=' +
          item.version
      : '',
    0,
  );
  return (
    <>
      <h3>Approved blueprints</h3>
      {paths.length ? (
        <div className="ia-line">
          {paths.map((p) => {
            const key = p.name + '/' + p.version;
            return (
              <button
                className={key === ref ? 'selected' : ''}
                key={key}
                onClick={() => {
                  set({});
                  select(key);
                }}
              >
                {p.name} · {p.version}
              </button>
            );
          })}
        </div>
      ) : (
        <p>No published version in this destination.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {item && data && (
        <>
          <Graph nodes={data.stacks} />
          <p>The service name prefixes all stacks. Only published choices can be changed.</p>
          <div className="gp-fields">
            <label>
              Service name
              <input
                placeholder="orders"
                value={service}
                maxLength={26}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            {data.fields.map((f) => (
              <Choice
                key={f.key}
                field={f}
                value={values[f.key]}
                change={(v) => set({ ...values, [f.key]: v })}
              />
            ))}
          </div>
          <Review
            key={ref}
            call={call}
            payload={{
              mode: 'consume',
              cluster: g.cluster,
              namespace: g.namespace,
              ...item,
              service,
              values,
            }}
            enabled={valid(service) && data.fields.every((f) => values[f.key] !== undefined)}
          />
        </>
      )}
    </>
  );
}
export function GoldenPaths({
  groups,
  call,
  close,
}: {
  groups: Group[];
  call: Call;
  close: () => void;
}) {
  const [destination, select] = useState('');
  const [legacy, setLegacy] = useState(false);
  const key = (g: Group) => g.cluster + '/' + g.namespace;
  const g = (destination ? groups.find((item) => key(item) === destination) : groups[0]) as
    Destination | undefined;
  return (
    <section className="ia-card gp">
      <button onClick={close}>
        <ArrowLeft /> Back to fleet
      </button>
      <div className="gp-target">
        <label>
          Destination
          <select
            value={g ? key(g) : ''}
            onChange={(e) => {
              select(e.target.value);
              setLegacy(false);
            }}
          >
            <option value="" disabled>
              Choose…
            </option>
            {groups.map((d) => (
              <option key={key(d)} value={key(d)}>
                {d.team} · {d.environment} · {key(d)}
              </option>
            ))}
          </select>
        </label>
        {g && (
          <strong>
            {g.golden.repository} · {g.golden.branch}
          </strong>
        )}
      </div>
      {g?.golden.registry && (g.golden.types || g.golden.published?.length) ? (
        <button onClick={() => setLegacy(!legacy)}>
          {legacy ? 'Versioned catalog' : 'Legacy blueprints'}
        </button>
      ) : null}
      {!g ? (
        <p role="alert">No connected destination selected.</p>
      ) : g.golden.unavailable ? (
        <p role="alert">{g.golden.unavailable}</p>
      ) : g.golden.registry && !legacy ? (
        <OfferingCatalog
          key={key(g) + g.golden.mode}
          group={g}
          call={call}
          design={g.golden.mode === 'design'}
        />
      ) : g.golden.mode === 'design' ? (
        <Builder key={key(g)} g={g} call={call} />
      ) : (
        <Request key={key(g)} g={g} call={call} />
      )}
    </section>
  );
}
