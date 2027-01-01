import { ProposalStatus } from './ProposalStatus.js';
import { useLanguage } from './language.js';
import type { ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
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
import { HostLink } from './navigation.js';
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
  delivery?: string;
  specDigest?: string;
  templateCommit?: string;
  confirmation?: string;
  owner?: string;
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
  const { t } = useLanguage();
  const columns = layers(nodes);
  if (!columns)
    return <p role="alert">{t('Dependency cycle. Remove a dependency before previewing.')}</p>;
  return (
    <div className="gp-graph" aria-label={t('Deployment order')}>
      {columns.map((layer, index) => (
        <div key={index} className="gp-layer">
          <small>
            {t('Stage')} {index + 1}
          </small>
          {layer.map((n) => {
            const [title, Icon] = kinds[n.type];
            const content = (
              <>
                <span>
                  <Icon /> {t(title)}
                </span>
                <strong>{n.name}</strong>
                <small>
                  {n.dependsOn.length
                    ? t('After') + ' ' + n.dependsOn.join(', ')
                    : t('No dependencies')}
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
  const { t } = useLanguage();
  return (
    <label>
      {f.key} · {f.type === 'secretRef' ? t('Secret reference') : f.type}
      <select
        aria-label={f.key}
        value={value === undefined ? '' : String(f.choices.indexOf(value))}
        onChange={(e) => change(f.choices[Number(e.target.value)])}
      >
        <option disabled value="">
          {t('Select…')}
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
  guided,
  compare = false,
  diagnostics,
}: {
  diagnostics?: string;
  compare?: boolean;
  guided?: { controls: ReactNode; outline: (names?: string[]) => ReactNode; target?: ReactNode };
  call: Call;
  payload: { mode: 'design' | 'consume' } & Record<string, unknown>;
  enabled: boolean;
}) {
  const { t } = useLanguage();
  const key = JSON.stringify(payload);
  const [compared, check] = useState(false);
  const [view, set] = useState<{ key: string; preview: Preview }>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [task, done] = useState<{
      id?: string;
      key: string;
      request?: string;
      direct: boolean;
      stage:
        'pending' | 'registered' | 'queued' | 'uncertain' | 'duplicate' | 'unlinked' | 'refused';
    }>();
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const description = useId();
  const preview = view?.key === key ? view.preview : undefined;
  const direct = preview?.delivery === 'kubernetesIntent';
  const submitted = task?.key === key;
  const definition = (payload.ref ?? payload.definition ?? payload) as {
    version?: string;
    id?: string;
    name?: string;
  };
  useEffect(() => {
    if (view && (view.key !== key || !enabled)) set(undefined);
  }, [key, view, enabled]);
  useEffect(() => {
    if (submitted) feedback.current?.focus();
  }, [submitted]);
  async function run(submit: boolean) {
    if (
      lock.current ||
      !enabled ||
      submitted ||
      (submit && (!preview || (compare && (!preview.previous || !compared))))
    )
      return;
    lock.current = true;
    wait(true);
    fail('');
    if (!submit) check(false);
    const request = preview?.confirmation;
    try {
      if (!submit) {
        set({
          key,
          preview: (await call(
            ('definition' in payload &&
              ['portal.iacstack.io/v1alpha2', 'portal.iacstack.io/v1alpha3'].includes(
                (payload.definition as { apiVersion: string }).apiVersion,
              )) ||
              payload.model === 'composition' ||
              'ref' in payload
              ? 'catalog/preview'
              : 'golden/preview',
            payload,
          )) as Preview,
        });
      } else if (preview) {
        const receipt = { key, request, direct };
        done({ ...receipt, stage: 'pending' });
        const values = {
          payload: key,
          stamp: preview.stamp,
          ...(request ? { confirmation: request } : {}),
        };
        if (direct && !request) throw Error();
        if (request) {
          const registration = (await call('requests', values)) as {
            id: string;
            state: string;
            dispatchAllowed: boolean;
            dispatchOwner?: 'server';
          };
          if (
            registration.id !== request ||
            typeof registration.dispatchAllowed !== 'boolean' ||
            (registration.dispatchAllowed && registration.state !== 'registered')
          )
            throw Error();
          if (registration.dispatchOwner === 'server') {
            if (registration.dispatchAllowed) throw Error();
            const state = registration.state;
            done({
              ...receipt,
              stage:
                state === 'refused'
                  ? 'refused'
                  : state === 'uncertain' || state === 'flowFailed'
                    ? 'uncertain'
                    : state === 'queued'
                      ? 'queued'
                      : 'duplicate',
            });
            return;
          }
          if (!registration.dispatchAllowed) {
            done({ ...receipt, stage: 'duplicate' });
            return;
          }
          done({ ...receipt, stage: 'registered' });
        }
        const result = (await call('golden/task', {
          templateRef: direct
            ? 'template:default/iacstack-intent'
            : 'template:default/iacstack-golden',
          values,
        })) as { id?: string };
        if (!result.id || !/^[a-zA-Z0-9_-]{1,128}$/.test(result.id))
          throw Error('Task unconfirmed');
        const acknowledged = { ...receipt, id: result.id };
        done({ ...acknowledged, stage: 'queued' });
        if (request)
          try {
            await call('requests/' + encodeURIComponent(request) + '/task', { task: result.id });
          } catch {
            done({ ...acknowledged, stage: 'unlinked' });
          }
      }
    } catch {
      if (submit) done({ key, request, direct, stage: 'uncertain' });
      else {
        set(undefined);
        fail('Preview unavailable. Check inputs, scope, runtime and the published revision.');
      }
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const files = preview && (
    <div className="gp-files">
      {preview.files.map((f) => (
        <details key={f.path} open={!guided}>
          <summary>{f.path}</summary>
          <pre>{f.content}</pre>
        </details>
      ))}
    </div>
  );
  const receipt = task && (
    <div ref={feedback} tabIndex={-1} className="ia-submission">
      {!submitted && <strong>{t('Previous submission.')}</strong>}
      <p role={task.stage === 'uncertain' || task.stage === 'unlinked' ? 'alert' : 'status'}>
        {t(
          task.stage === 'refused'
            ? 'Submission stopped before dispatch. Check the configuration and preview again.'
            : task.stage === 'pending'
              ? 'Submission in progress. Wait for confirmation.'
              : task.stage === 'registered'
                ? 'Request registered. Waiting for Scaffolder.'
                : task.stage === 'duplicate'
                  ? 'Already registered. Check My Requests for the existing receipt.'
                  : task.stage === 'uncertain'
                    ? task.request
                      ? 'Task not confirmed. Ask the platform team to check the queue. Do not resubmit.'
                      : 'Submission unconfirmed. Check Scaffolder tasks and Git before submitting again.'
                    : task.stage === 'unlinked'
                      ? 'Task created. Link unconfirmed. Ask the platform team to check the receipt. Do not resubmit.'
                      : 'Submitted to Scaffolder.',
        )}
      </p>
      {task.request ? (
        <p>
          <HostLink to={{ request: task.request }}>
            {t('My Requests')} <ArrowRight />
          </HostLink>
          <small>{task.request}</small>
          {task.id && <small>{t('Check My Requests for delivery and execution status.')}</small>}
        </p>
      ) : (
        <p>{t('Task tracking only. Ask the platform team to enable tracked catalog requests.')}</p>
      )}
      {task.id && (
        <HostLink to={{ task: task.id }}>
          {t(task.direct ? 'Track task' : 'Track task and review PR or MR')} <ArrowRight />
        </HostLink>
      )}
      {!task.request && task.id && !task.direct && 'catalog' in payload && submitted && (
        <>
          <HostLink to={{ proposal: task.id }}>{t('Reopen proposal status')}</HostLink>
          <ProposalStatus key={task.id} id={task.id} call={call} />
        </>
      )}
    </div>
  );
  const submitButton = !submitted && preview && enabled && (
    <>
      <button
        type="button"
        disabled={busy || (compare && !compared)}
        aria-describedby={busy ? description : compare ? description + '-comparison' : undefined}
        className="primary"
        onClick={() => dialog.current?.showModal()}
      >
        {direct ? (
          t('Create intent')
        ) : (
          <>
            <GitPullRequest /> {t('Submit for review')}
          </>
        )}
      </button>
      <dialog className="ia-confirm" aria-labelledby={description + '-title'} ref={dialog}>
        <h3 id={description + '-title'}>
          {t(direct ? 'Create declarative intent in' : 'Open a PR or MR for human review in')}{' '}
          {preview.destination}?
        </h3>
        {preview.owner && (
          <p>
            {t('Owner')} · {preview.owner}
          </p>
        )}
        <p>
          {definition.id ?? definition.name}{' '}
          {definition.version && (
            <strong>
              {t('Version')} · {definition.version}
            </strong>
          )}
        </p>
        {guided?.target}
        <p>
          {t(
            direct
              ? 'The Controller may start immediately. Plan approval follows the destination policy.'
              : 'The proposal goes to Git for independent review. Resources can only be created after approval and synchronization.',
          )}
        </p>
        <ul>
          {preview.files.map((f) => (
            <li key={f.path}>
              <strong>{f.name}</strong> · <code>{f.path}</code>
            </li>
          ))}
        </ul>
        <div className="ia-line">
          <button type="button" onClick={() => dialog.current?.close()}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              dialog.current?.close();
              void run(true);
            }}
          >
            {t('Confirm submission')}
          </button>
        </div>
      </dialog>
    </>
  );
  if (guided) {
    const phase = submitted ? 2 : preview && enabled ? 1 : 0;
    return (
      <section className="of-journey">
        <ol className="of-progress">
          {['Configure', 'Review', 'Track'].map((name, i) => (
            <li
              key={name}
              aria-current={phase === i ? 'step' : undefined}
              className={i < phase ? 'of-done' : ''}
            >
              <span>{phase > i ? '✓' : i + 1}</span>
              {t(name)}
            </li>
          ))}
        </ol>
        {phase === 0 ? (
          <div className="of-columns">
            <div className="of-section of-config">
              {guided.controls}
              {error && <p role="alert">{t(error)}</p>}
              <div className="of-next">
                <small id={description}>
                  {busy
                    ? t('Generating preview…')
                    : enabled
                      ? t('You can still edit before submission.')
                      : t('Complete the required fields to continue.')}
                </small>
                <button
                  aria-describedby={description}
                  className="primary"
                  disabled={!enabled || busy}
                  onClick={() => run(false)}
                >
                  {t('Preview files')} <ArrowRight />
                </button>
              </div>
              {receipt}
            </div>
            {guided.outline()}
          </div>
        ) : (
          preview && (
            <div className="of-columns gp-review">
              <div>
                {guided.outline(preview.files.map((f) => f.name))}
                <div className="of-section">
                  <h3>
                    {t(direct ? 'Intents' : 'YAML files ·')} {preview.files.length}
                  </h3>
                  {files}
                </div>
              </div>
              <aside className="of-section of-git">
                <h3>
                  {direct ? (
                    t('Kubernetes intent')
                  ) : (
                    <>
                      <GitPullRequest /> {t('Git review')}
                    </>
                  )}
                </h3>
                {preview.owner && <p>{preview.owner}</p>}
                {preview.specDigest && (
                  <>
                    <p>{t('Public schema validation only')}</p>
                    <p>
                      SHA-256 · <code>{preview.specDigest}</code>
                    </p>
                    <p>
                      {t('Template commit')} · <code>{preview.templateCommit}</code>
                    </p>
                  </>
                )}
                {guided.target ?? <p>{preview.destination}</p>}
                <p>
                  {t(
                    direct
                      ? 'The Controller may start immediately. Plan approval follows the destination policy.'
                      : 'The proposal goes to Git for independent review. Resources can only be created after approval and synchronization.',
                  )}
                </p>
                {error && <p role="alert">{t(error)}</p>}
                {busy && !submitted && <small id={description}>{t('Generating preview…')}</small>}
                {submitButton}
                {!submitted && (
                  <>
                    <button
                      disabled={busy}
                      aria-describedby={busy ? description : undefined}
                      onClick={() => {
                        set(undefined);
                        fail('');
                      }}
                    >
                      <ArrowLeft /> {t('Edit request')}
                    </button>
                    <button
                      disabled={busy}
                      aria-describedby={busy ? description : undefined}
                      onClick={() => run(false)}
                    >
                      <RefreshCw /> {t('Regenerate preview')}
                    </button>
                  </>
                )}
                {receipt}
              </aside>
            </div>
          )
        )}
      </section>
    );
  }
  return (
    <section className="gp-review">
      {!preview && !submitted && (
        <small id={description}>
          {t(
            busy
              ? 'Generating preview…'
              : enabled
                ? 'You can still edit before submission.'
                : 'Complete the required fields to continue.',
          )}
        </small>
      )}
      {!preview && !submitted && (
        <button
          aria-describedby={[description, diagnostics].filter(Boolean).join(' ')}
          className="primary"
          disabled={!enabled || busy}
          onClick={() => run(false)}
        >
          {t('Preview files')} <ArrowRight />
        </button>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {preview && enabled && (
        <>
          <div className="ia-line gp-review-heading">
            <h3>
              {payload.mode === 'design'
                ? (payload.definition as { kind: string }).kind === 'Offering'
                  ? t('Review offering')
                  : t('Review blueprint')
                : t('Review infrastructure request')}{' '}
              · {preview.files.length} {preview.files.length === 1 ? t('file') : t('files')}
            </h3>
            {!submitted && (
              <button
                disabled={busy}
                aria-describedby={busy ? description : undefined}
                onClick={() => run(false)}
              >
                <RefreshCw /> {t('Regenerate preview')}
              </button>
            )}
          </div>
          <p>
            {preview.destination} {t('· Git review required · No direct apply')}
          </p>
          {preview.digest && (
            <p>
              {t('Definition SHA-256')} <code>{preview.digest}</code>
            </p>
          )}
          {preview.previous && (
            <details>
              <summary>
                {t('Compare with')} {preview.previous.path}
              </summary>
              <h4>{t('Changed lines')}</h4>
              <pre>{versionDiff(preview.previous.content, preview.files[0].content)}</pre>
              <h4>{t('Published definition')}</h4>
              <pre>{preview.previous.content}</pre>
              {compare && (
                <label>
                  <input
                    type="checkbox"
                    checked={compared}
                    onChange={(e) => check(e.target.checked)}
                  />
                  {t('I reviewed the changes to the published version.')}
                </label>
              )}
            </details>
          )}
          {compare && (
            <small id={description + '-comparison'}>
              {t(
                preview.previous
                  ? 'Open the comparison and review the changes before submitting.'
                  : 'Comparison unavailable. Check the original version with the platform team.',
              )}
            </small>
          )}
          {files}
          {busy && !submitted && <small id={description}>{t('Generating preview…')}</small>}
          {submitButton}
        </>
      )}
      {receipt}
    </section>
  );
}
function Builder({ g, call }: { g: Destination; call: Call }) {
  const { t } = useLanguage();
  const limit = useId();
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
      <h3>{t('Blueprint builder')}</h3>
      <p>
        {t(
          'Compose approved stack types. Fixed values stay in the blueprint. Expose only the choices a squad needs.',
        )}
      </p>
      <div className="gp-fields">
        <label>
          {t('Blueprint name')}
          <input
            placeholder="commerce"
            value={name}
            maxLength={26}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {t('Version')}
          <input value={version} maxLength={7} onChange={(e) => setVersion(e.target.value)} />
        </label>
      </div>
      <h4>{t('Add a stack')}</h4>
      <div className="ia-line">
        {types.map((type) => (
          <button
            aria-describedby={nodes.length >= 12 ? limit : undefined}
            disabled={nodes.length >= 12}
            key={type.type}
            onClick={() => add(type)}
          >
            <Plus />
            {t(kinds[type.type][0])}
          </button>
        ))}
      </div>
      {nodes.length >= 12 && (
        <small id={limit}>{t('A Golden Path can contain up to 12 stacks.')}</small>
      )}
      {!nodes.length ? (
        <p>{t('Choose a stack type to start.')}</p>
      ) : (
        <>
          <Graph nodes={nodes} selected={index} select={select} />
          <div className="gp-edit">
            <div className="ia-line">
              <h4>
                {t(kinds[node.type][0])} · {node.name}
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
                <Trash2 /> {t('Remove stack')}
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
            <h4>{t('Depends on')}</h4>
            {nodes.length === 1 ? (
              <p>{t('Add another stack to define a dependency.')}</p>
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
            {fields.length > 0 && <h4>{t('Parameters')}</h4>}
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
                      aria-label={t('Expose') + ' ' + f.key}
                      checked={'expose' in p}
                      onChange={(e) =>
                        write(e.target.checked ? { expose: true } : { fixed: f.choices[0] })
                      }
                    />
                    {t('Squad chooses')}
                  </label>
                </div>
              );
            })}
          </div>
        </>
      )}
      {!ready && nodes.length > 0 && (
        <p>
          {t(
            'Use a unique lowercase name of up to 26 characters, a version such as v1 and an acyclic graph.',
          )}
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
  const { t } = useLanguage();
  const [draft, edit] = useState(name);
  const reason = useId();
  return (
    <div className="ia-line">
      <label>
        {t('Stack name')}
        <input maxLength={26} value={draft} onChange={(e) => edit(e.target.value)} />
      </label>
      <button
        disabled={!valid(draft) || nodes.some((n) => n.name === draft)}
        aria-describedby={reason}
        onClick={() => rename(draft)}
      >
        {t('Rename')}
      </button>
      <small id={reason}>
        {t(
          !valid(draft) || nodes.some((n) => n.name === draft)
            ? 'Enter a new, unique lowercase stack name.'
            : 'Click Rename to update the graph and references.',
        )}
      </small>
    </div>
  );
}
function Request({ g, call }: { g: Destination; call: Call }) {
  const { t } = useLanguage();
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
      <h3>{t('Approved blueprints')}</h3>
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
        <p>{t('No published version in this destination.')}</p>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {item && data && (
        <>
          <Graph nodes={data.stacks} />
          <p>{t('The service name prefixes all stacks. Only published choices can be changed.')}</p>
          <div className="gp-fields">
            <label>
              {t('Service name')}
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
  const { t } = useLanguage();
  const [destination, select] = useState('');
  const [legacy, setLegacy] = useState(false);
  const key = (g: Group) => g.cluster + '/' + g.namespace;
  const g = (destination ? groups.find((item) => key(item) === destination) : groups[0]) as
    Destination | undefined;
  return (
    <section className="ia-card gp">
      <button onClick={close}>
        <ArrowLeft /> {t('Back to fleet')}
      </button>
      <div className="gp-target">
        <label>
          {t('Destination')}
          <select
            value={g ? key(g) : ''}
            onChange={(e) => {
              select(e.target.value);
              setLegacy(false);
            }}
          >
            <option value="" disabled>
              {t('Choose…')}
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
          {legacy ? t('Versioned catalog') : t('Legacy blueprints')}
        </button>
      ) : null}
      {g?.golden.mode === 'design' && (legacy || !g.golden.registry) && (
        <p>
          {t(
            'To migrate, create a new version in the versioned catalog. Review bindings and compare the preview before publishing. Existing blueprints stay unchanged.',
          )}
        </p>
      )}
      {!g ? (
        <p role="alert">{t('No connected destination selected.')}</p>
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
