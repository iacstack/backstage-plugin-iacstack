import { useLanguage } from './language.js';
import { Flow } from './Flow.js';
import { CatalogArt, CatalogIcon } from './CatalogArt.js';
import {
  type Value,
  type Property,
  type Schema,
  printable,
  fits,
  Input,
  SchemaEditor,
  validChoices,
} from './CatalogFields.js';
import type { Library } from './model.js';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CircleCheck,
  SlidersHorizontal,
  CircleAlert,
  Pencil,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Layers3,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Call, Group } from './model.js';
import { useRead } from './Portal.js';
import { Review } from './GoldenPaths.js';

type Ref = { kind: 'Offering' | 'GoldenPath'; id: string; version: string; digest: string };
type Meta = {
  title: string;
  description?: string;
  category?: string;
  domain?: string;
  owner?: string;
  technology?: string;
  tags?: string[];
};
type Entry = Ref & Meta & { deprecated?: boolean; offeringCount?: number };
type Output = { stack: string; name: string };
type Binding =
  | { output: Output }
  | { context: string }
  | { fixed: Value }
  | { shared: string }
  | { expose: true }
  | { useDefault: true };
type Stack = {
  name: string;
  offering: Ref;
  parameters: Record<string, Binding>;
  dependsOn: string[];
};
type Source = {
  engine?: string;
  repository: string;
  path: string;
  workflow: string;
  revision: string;
  release?: string;
};
type Base = Meta & {
  namePattern?: string;
  displayPattern?: string;
  apiVersion: string;
  id: string;
  version: string;
};
type Offering = Base & {
  wireProfile?: 'native-json-v1';
  outputs?: Record<string, { type: Property['type']; description?: string }>;
  executionData?: string[];
  allowedOverrides?: Record<string, { enum: Value[] }>;
  lifecycle?: { deletionPolicy: 'Retain' };
  reconciliation?: {
    mode: 'OnDemand' | 'Continuous';
    driftCheckMode?: 'ReadOnly' | 'Reconcile';
    driftCheckInterval?: string;
  };
  kind: 'Offering';
  contexts?: Record<string, string>;
  source: Source;
  schema: Schema;
};
type Path = Base & { kind: 'GoldenPath'; stacks: Stack[]; shared: Schema };
type Form = {
  shared?: Schema;
  fields: {
    name: string;
    title: string;
    offering: string;
    version: string;
    schema: Schema;
    outputs?: Offering['outputs'];
    dependsOn: string[];
    reconciliation?: Offering['reconciliation'];
  }[];
};
type Detail = {
  form: Form;
  definition?: Offering | Path;
  modules?: Offering[];
  lifecycle: { version: string; newer: boolean; deprecated: boolean | null };
};
type Target = { cluster: string; namespace: string } | { catalog: string };
type Page = {
  items: Entry[];
  total: number;
  page: number;
  size: number;
  facets: Record<string, string[]>;
};
const empty = (): Schema => ({
  type: 'object',
  additionalProperties: false,
  properties: {},
  required: [],
});
const blank = {
  apiVersion: 'portal.iacstack.io/v1alpha2',
  id: '',
  version: 'v1',
  title: '',
};
const pin = ({ id, version, kind, digest }: Ref) => ({ id, version, kind, digest });
const route = (target: Target) =>
  'catalog' in target
    ? 'libraries/' + target.catalog + '/'
    : 'catalog/' + target.cluster + '/' + target.namespace + '/';
const lookup = (t: Target, r: Ref) => route(t) + 'details?' + new URLSearchParams(pin(r));
const valid = (s: string) => /^[a-z0-9](?:[a-z0-9-]{0,24}[a-z0-9])?$/.test(s);
const moduleKey = (v: { id: string; version: string }) => v.id + '@' + v.version;
const moduleMap = (items: Offering[]) => Object.fromEntries(items.map((o) => [moduleKey(o), o]));
const outputOnly = (p: Property) => (p.type === 'array' || p.type === 'object') && !p.enum;
const outputID = (o: Output) => o.stack + '.' + o.name;
const publicKey = (key: string) =>
  !/credential|passw|secret|token|approval|auth|access_key|private_key|api_key|backend|state_key|statekey|workflow|serviceaccount|service_account|namespace|policy|revision|source|destroy|command|script|shell|tf_args|constructor|prototype|pem|certificate|_ref$/i.test(
    key,
  ) && key !== '__proto__';
function references(n: Stack, name: string) {
  return Object.values(n.parameters).some((b) => 'output' in b && b.output.stack === name);
}
function outputChoices(
  stacks: Stack[],
  modules: Record<string, Offering>,
  node: Stack,
  key: string,
) {
  const consumer = modules[moduleKey(node.offering)],
    prop = consumer.schema.properties[key];
  if (
    !consumer.wireProfile ||
    consumer.contexts?.[key] ||
    consumer.allowedOverrides?.[key] ||
    !publicKey(key) ||
    prop.enum ||
    prop.pattern ||
    prop.minimum !== undefined ||
    prop.maximum !== undefined
  )
    return [];
  return stacks
    .slice(0, stacks.indexOf(node))
    .flatMap((n) => {
      const producer = modules[moduleKey(n.offering)];
      if (
        !node.dependsOn.includes(n.name) ||
        !producer.wireProfile ||
        producer.reconciliation?.mode !== 'Continuous'
      )
        return [];
      return Object.entries(producer.outputs ?? {})
        .filter(([, o]) => o.type === prop.type)
        .map(([name]) => ({ stack: n.name, name }));
    })
    .sort(
      (a, b) =>
        Number(b.name === key) - Number(a.name === key) ||
        outputID(a).localeCompare(outputID(b), 'en'),
    );
}
function wouldCycle(stacks: Stack[], node: Stack, dependency: string) {
  const seen = new Set<string>();
  function visits(name: string): boolean {
    if (name === node.name) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    return !!stacks.find((n) => n.name === name)?.dependsOn.some(visits);
  }
  return visits(dependency);
}
function PublicationsEditor({
  offering,
  update,
}: {
  offering: Offering;
  update: (o: Offering) => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState(''),
    [type, setType] = useState<Property['type']>('string');
  const outputs = offering.outputs ?? {};
  return (
    <section className="of-section of-schema">
      <h4>
        {t('Public outputs')} <span className="of-version">{Object.keys(outputs).length}</span>
      </h4>
      <p>
        {t(
          'Declare the JSON type returned by the workflow. Only publish non-sensitive values. Other stacks can use these outputs after a successful run.',
        )}
      </p>
      {Object.entries(outputs).map(([key, o]) => (
        <div className="ia-line of-field" key={key}>
          <strong>{key}</strong>
          <code>{o.type}</code>
          <label className="of-output-help">
            {t('Description')}
            <input
              maxLength={240}
              value={o.description ?? ''}
              aria-label={t('Description') + ' · ' + key}
              onChange={(e) =>
                update({
                  ...offering,
                  outputs: {
                    ...outputs,
                    [key]: { ...o, description: e.target.value || undefined },
                  },
                })
              }
            />
          </label>
          <button
            aria-label={t('Remove output') + ' ' + key}
            onClick={() => {
              const next = { ...outputs };
              delete next[key];
              update({ ...offering, outputs: Object.keys(next).length ? next : undefined });
            }}
          >
            <Trash2 /> {t('Remove')}
          </button>
        </div>
      ))}
      <div className="ia-line">
        <label>
          {t('Output name')}
          <input
            maxLength={32}
            value={name}
            placeholder="subnet_id"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {t('Output type')}
          <select value={type} onChange={(e) => setType(e.target.value as Property['type'])}>
            {['string', 'integer', 'boolean', 'array', 'object'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <button
          disabled={
            Object.keys(outputs).length >= 32 ||
            !/^[a-z][a-z0-9_]{0,31}$/.test(name) ||
            !publicKey(name) ||
            name in outputs
          }
          onClick={() => {
            update({ ...offering, outputs: { ...outputs, [name]: { type } } });
            setName('');
          }}
        >
          <Plus />
          {t('Add output')}
        </button>
      </div>
      {name && !publicKey(name) && (
        <small role="alert">{t('Choose a public, non-sensitive output name.')}</small>
      )}
      <details>
        <summary>{t('Public execution metadata · Optional')}</summary>
        <label>
          {t('Environment variable names · comma separated')}
          <input
            placeholder="BUILD_ID, REGION"
            defaultValue={offering.executionData?.join(', ') ?? ''}
            onChange={(e) => {
              const names = e.target.value
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean);
              update({ ...offering, executionData: names.length ? names : undefined });
            }}
          />
        </label>
        <small>
          {t(
            'Informational only. The workflow must opt in to collection. These values cannot supply inputs.',
          )}
        </small>
      </details>
    </section>
  );
}
export function VersionBadges({ status }: { status: Detail['lifecycle'] }) {
  const { t } = useLanguage();
  return (
    <span className="ia-line">
      <strong>{status.version}</strong>
      {status.newer && <span className="ia-badge live">{t('New version available')}</span>}
      {status.deprecated === true ? (
        <span className="ia-badge warn">{t('Deprecated')}</span>
      ) : status.deprecated === null ? (
        <small>{t('Deprecation unknown')}</small>
      ) : null}
    </span>
  );
}
function OrderForm({
  library,
  form,
  call,
  target,
  definition,
  base,
  selected,
  entry,
}: {
  entry?: Entry;
  form: Form;
  call: Call;
  target: Target;
  library?: Library;
  definition?: Path | Offering;
  base?: Ref;
  selected?: Ref;
}) {
  const { t } = useLanguage();
  const [service, setService] = useState(''),
    [values, setValues] = useState<Record<string, Value>>({});
  const sample = !!definition;
  const destinations = library?.destinations ?? [];
  const [chosen, choose] = useState('');
  const destination =
    destinations.length === 1 ? destinations[0] : destinations.find((d) => d.id === chosen);
  const payload = {
    ...target,
    ...(destination ? { destination: destination.id } : {}),
    mode: 'consume' as const,
    ref: selected,
    service,
    values,
  };
  const [result, show] = useState<{
    key: string;
    files?: { path: string; content: string }[];
    error?: string;
  }>();
  const [busy, wait] = useState(false);
  const body = { ...target, mode: 'design', definition, base, service, values };
  const key = JSON.stringify(body);
  let complete = valid(service) && (!library || sample || !!destination);
  const group = (prefix: string, s: Schema) => (
    <div className="gp-fields">
      {Object.entries(s.properties).map(([k, p]) => {
        const id = prefix + '.' + k,
          required = s.required.includes(k) && p.default === undefined;
        if (outputOnly(p)) {
          if (required) complete = false;
          return (
            <small key={id}>
              {k} ·{' '}
              {required
                ? t('Requires a Golden Path with a dependency output.')
                : t('Omitted unless connected in a Golden Path.')}
            </small>
          );
        }
        const v = values[id] ?? p.default;
        const invalid = v !== undefined && !fits(p, v);
        if (invalid || (required && v === undefined)) complete = false;
        return (
          <Input
            key={id}
            name={id}
            prop={p}
            required={required}
            invalid={invalid || (required && v === undefined)}
            value={values[id]}
            write={(v) => {
              const next = { ...values };
              if (v === undefined) delete next[id];
              else next[id] = v;
              setValues(next);
            }}
          />
        );
      })}
    </div>
  );
  function summary(prefix: string, s: Schema) {
    return Object.entries(s.properties).map(([key, p]) => {
      const v = values[prefix + '.' + key] ?? p.default;
      if (v === undefined || key.endsWith('_ref')) return null;
      return (
        <small key={key}>
          {p.title ?? key} · <b>{printable(v)}</b>
        </small>
      );
    });
  }
  const policy = (n: Form['fields'][number]) =>
    n.reconciliation && (
      <small className="of-sync">
        {n.reconciliation.mode === 'OnDemand'
          ? t('Idle on registration. Only an individual request can start work.')
          : t('Initial sync may write.')}
        {n.reconciliation.driftCheckMode &&
          ' ' +
            n.reconciliation.driftCheckMode +
            ' ' +
            t('every') +
            ' ' +
            n.reconciliation.driftCheckInterval +
            '.'}
        {n.reconciliation.driftCheckMode === 'Reconcile' &&
          ' ' + t('Check the repair window and review policy before submission.')}
      </small>
    );
  const outline = (names?: string[]) => (
    <section className="of-section of-outline">
      {!names && <CatalogArt meta={entry ?? {}} />}
      <h3>{names ? t('Infrastructure summary') : t('What will be created')}</h3>
      {names && (
        <div className="ia-line">
          <b>{service}</b>{' '}
          {destination && (
            <span className="of-version">
              {destination.id} · {destination.cluster}/{destination.namespace}{' '}
              {destination.delivery === 'kubernetesIntent' ? '· Kubernetes' : ''}
            </span>
          )}
        </div>
      )}
      {form.shared && summary('shared', form.shared)}
      <div className="of-steps">
        {form.fields.map((n, i) => (
          <div key={n.name} className="of-step">
            <CatalogIcon meta={form.fields.length === 1 && entry ? entry : {}} />
            <div>
              <strong>{names?.[i] ?? n.title}</strong>
              <small>
                {names ? n.title : n.name} · {n.version}
              </small>
              {!!n.dependsOn.length && (
                <small>
                  {t('After')} {n.dependsOn.join(', ')}
                </small>
              )}
              {summary(n.name, n.schema)}
              {policy(n)}
            </div>
          </div>
        ))}
      </div>
      {names ? (
        <p>{t('Retain · Removing the files preserves the infrastructure.')}</p>
      ) : (
        <p>{t('Review the generated names and files before submitting.')}</p>
      )}
    </section>
  );
  const inputs = (
    <>
      <h3>{sample ? t('Preview as squad · Simulation') : t('Request infrastructure')}</h3>
      {sample && <p>{t('Sample inputs in your design scope. No task, proposal or apply.')}</p>}
      {library && !sample && (
        <div className="of-destination">
          {destinations.length > 1 && (
            <label>
              {t('Destination')}
              <select value={chosen} onChange={(e) => choose(e.target.value)}>
                <option value="">{t('Choose a destination…')}</option>
                {destinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} · {d.cluster}/{d.namespace} ·{' '}
                    {d.delivery === 'kubernetesIntent' ? 'Kubernetes' : 'Git'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {destination && destinations.length === 1 && (
            <div className="of-value">
              <span>{t('Destination')}</span>
              <strong>
                {destination.id} · {destination.cluster}/{destination.namespace}{' '}
                {destination.delivery === 'kubernetesIntent' ? '· Kubernetes' : ''}
              </strong>
            </div>
          )}
        </div>
      )}
      <label className="of-name">
        {library ? t('Instance name') : t('Service name')}
        <input
          maxLength={26}
          aria-invalid={!!service && !valid(service)}
          value={service}
          placeholder={library ? 'my-instance' : 'payment-web'}
          onChange={(e) => setService(e.target.value)}
        />
      </label>
      <small className={service && !valid(service) ? 'of-invalid' : ''}>
        {t(
          'Use up to 26 lowercase letters, numbers and hyphens. Start and end with a letter or number.',
        )}
      </small>
      {form.shared && Object.keys(form.shared.properties).length > 0 && (
        <>
          <h4>{t('Shared parameters')}</h4>
          {group('shared', form.shared)}
        </>
      )}
      {form.fields
        .filter((n) => Object.keys(n.schema.properties).length > 0)
        .map((n) => (
          <div className="of-fields" key={n.name}>
            <h4>
              {n.name} · {n.title} <small>{n.version}</small>
            </h4>
            {group(n.name, n.schema)}
            {sample && policy(n)}
          </div>
        ))}
    </>
  );
  return (
    <section className="of-order">
      {sample ? (
        <>
          {inputs}
          <button
            disabled={!complete || busy}
            onClick={async () => {
              wait(true);
              try {
                const res = (await call('catalog/simulate', body)) as {
                  files: { path: string; content: string }[];
                };
                show({ key, files: res.files });
              } catch {
                show({ key, error: 'Simulation unavailable. Check bindings and inputs.' });
              } finally {
                wait(false);
              }
            }}
          >
            <Eye /> {t('Simulate manifests')}
          </button>
          {result?.key === key &&
            (result.error ? (
              <p role="alert">{t(result.error)}</p>
            ) : (
              result.files?.map((f) => (
                <details key={f.path} open>
                  <summary>{f.path}</summary>
                  <pre>{f.content}</pre>
                </details>
              ))
            ))}
        </>
      ) : (
        <Review
          call={call}
          enabled={complete}
          payload={payload}
          guided={{
            controls: inputs,
            outline,
            target:
              destination?.delivery === 'kubernetesIntent' ? (
                <p>
                  {destination.id} · {destination.cluster}/{destination.namespace}{' '}
                  {destination.delivery === 'kubernetesIntent' ? '· Kubernetes' : ''}
                </p>
              ) : (
                destination && (
                  <dl className="of-target">
                    <dt>{t('Repository')}</dt>
                    <dd>{destination.repository}</dd>
                    <dt>{t('Target branch')}</dt>
                    <dd>{destination.branch}</dd>
                    <dt>{t('Directory')}</dt>
                    <dd>
                      {destination.root}/{destination.cluster}/{destination.namespace}
                    </dd>
                  </dl>
                )
              ),
          }}
        />
      )}
    </section>
  );
}
// Changing an input cannot widen a separately reviewed operational override.
function retainedOverrides(d: Offering, schema: Schema) {
  const rules = Object.entries(d.allowedOverrides ?? {}).filter(([key]) =>
    Object.hasOwn(schema.properties, key),
  );
  return rules.length ? Object.fromEntries(rules) : undefined;
}
function Designer({
  library,
  d,
  base,
  modules,
  set,
  call,
  target,
  add,
}: {
  d: Path | Offering;
  library?: Library;
  base?: Ref;
  modules: Record<string, Offering>;
  set: (d: Path | Offering) => void;
  call: Call;
  target: Target;
  add: () => void;
}) {
  const { t } = useLanguage();
  const [selected, select] = useState(0),
    [preview, simulate] = useState(false);
  const [identifying, identityForm] = useState(!base || d.kind === 'Offering');
  const [edited, text] = useState<string>();
  const simulationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preview) simulationRef.current?.scrollIntoView({ block: 'start' });
  }, [preview]);
  const { data } = useRead<{ bindings: Source[] }>(
    call,
    d.kind === 'Offering' ? route(target) + 'bindings' : '',
    0,
  );
  const node = d.kind === 'GoldenPath' ? d.stacks[selected] : undefined;
  const module = node && modules[moduleKey(node.offering)];
  const [bindingFilter, filterBindings] = useState('');
  const rename = edited ?? node?.name ?? '';
  const change = (patch: Partial<Stack>) => {
    if (d.kind === 'GoldenPath')
      set({ ...d, stacks: d.stacks.map((n, i) => (i === selected ? { ...n, ...patch } : n)) });
  };
  const names = d.kind === 'GoldenPath' ? d.stacks.map((n) => n.name) : [];
  const form: Form =
    d.kind === 'Offering'
      ? {
          fields: [
            {
              name: 'instance',
              version: d.version,
              offering: d.id,
              title: d.title,
              schema: {
                ...d.schema,
                properties: Object.fromEntries(
                  Object.entries(d.schema.properties).filter(([k]) => !d.contexts?.[k]),
                ),
              },
              dependsOn: [],
              reconciliation: d.reconciliation,
            },
          ],
        }
      : {
          shared: d.shared,
          fields: d.stacks.map((n) => {
            const m = modules[moduleKey(n.offering)],
              schema = m.schema;
            return {
              name: n.name,
              title: m.title,
              offering: m.id,
              version: m.version,
              dependsOn: n.dependsOn,
              reconciliation: m.reconciliation,
              schema: {
                ...schema,
                properties: Object.fromEntries(
                  Object.entries(schema.properties).filter(([k]) => 'expose' in n.parameters[k]),
                ),
              },
            };
          }),
        };
  const payload = { ...target, mode: 'design' as const, definition: d, base };
  const missingOutputs =
    d.kind === 'Offering'
      ? []
      : d.stacks.flatMap((n) =>
          Object.entries(n.parameters)
            .filter(([key, b]) => {
              const o = modules[moduleKey(n.offering)];
              if ('output' in b)
                return !outputChoices(d.stacks, modules, n, key).some(
                  (v) => outputID(v) === outputID(b.output),
                );
              return (
                outputOnly(o.schema.properties[key]) &&
                !('useDefault' in b && !o.schema.required.includes(key))
              );
            })
            .map(([key]) => n.name + '.' + key),
        );
  const missingOutput = missingOutputs.length > 0;
  const invalidOverride =
    d.kind === 'Offering' &&
    Object.entries(d.allowedOverrides ?? {}).some(([key, rule]) => {
      const p = d.schema.properties[key];
      return (
        !!d.contexts?.[key] ||
        !p ||
        !rule.enum.every((v) => fits(p, v)) ||
        (p.default !== undefined && !rule.enum.some((v) => printable(v) === printable(p.default!)))
      );
    });
  const invalidSchema = Object.values(
    d.kind === 'Offering' ? d.schema.properties : d.shared.properties,
  ).some((p) => !validChoices(p));
  const enabled =
    !invalidSchema &&
    !invalidOverride &&
    !missingOutput &&
    valid(d.id) &&
    /^v[1-9]\d{0,5}$/.test(d.version) &&
    d.title.trim() !== '' &&
    (d.kind === 'Offering'
      ? !!d.source.path
      : d.stacks.length > 0 &&
        d.stacks.every(
          (n) =>
            n.dependsOn.every((v) => names.includes(v)) &&
            Object.entries(n.parameters).every(
              ([key, b]) =>
                !('fixed' in b) ||
                fits(modules[moduleKey(n.offering)].schema.properties[key], b.fixed),
            ),
        )) &&
    (!base || Number(d.version.slice(1)) > Number(base.version.slice(1)));
  return (
    <section className={'of-designer ' + (d.kind === 'Offering' ? 'of-offering' : 'of-path')}>
      <div className="ia-line of-heading">
        <button
          disabled={(!d.id || missingOutput || invalidSchema || invalidOverride) && !preview}
          onClick={() => simulate(!preview)}
        >
          <Eye />
          {preview ? t('Close simulation') : t('Preview as squad')}
        </button>
        <h3>
          {d.title || (d.kind === 'Offering' ? t('Offering editor') : t('Golden Path builder'))}
        </h3>
        <span className="of-version">{d.version}</span>
        {d.kind === 'GoldenPath' && (
          <button aria-expanded={identifying} onClick={() => identityForm(!identifying)}>
            <Pencil /> {t('Identification')}
          </button>
        )}
        {base && (
          <small>
            {t('New version from')} {moduleKey(base)} · {base.digest.slice(0, 12)}
          </small>
        )}
      </div>
      <div className="of-edit-layout">
        <div className="of-section of-meta" hidden={!identifying}>
          <h4>{t('Identification')}</h4>
          <div className="gp-fields">
            {(['id', 'version', 'title', 'description'] as const).map((k) => (
              <label key={k}>
                {k === 'id' ? 'ID' : t(k[0].toUpperCase() + k.slice(1))}
                {k === 'description' ? (
                  <textarea
                    maxLength={240}
                    rows={3}
                    value={d.description ?? ''}
                    onChange={(e) => set({ ...d, description: e.target.value || undefined })}
                  />
                ) : (
                  <input
                    disabled={k === 'id' && !!base}
                    maxLength={k === 'title' ? 64 : 26}
                    value={d[k]}
                    onChange={(e) => set({ ...d, [k]: e.target.value })}
                  />
                )}
              </label>
            ))}
          </div>
          <details className="of-section">
            <summary>{t('Catalog details · Optional')}</summary>
            <div className="gp-fields">
              {(['category', 'technology', 'domain', 'owner'] as const).map((k) => (
                <label key={k}>
                  {t(k)}
                  <input
                    value={d[k] ?? ''}
                    maxLength={26}
                    onChange={(e) =>
                      set({
                        ...d,
                        [k]:
                          e.target.value ||
                          (['version', 'id', 'title'].includes(k) ? '' : undefined),
                      })
                    }
                  />
                </label>
              ))}
              <label>
                {t('Tags')}
                <input
                  value={d.tags?.join(',') ?? ''}
                  onChange={(e) =>
                    set({ ...d, tags: e.target.value ? e.target.value.split(',') : undefined })
                  }
                />
              </label>
            </div>
          </details>
          <details className="of-section">
            <summary>{t('Instance naming · Optional')}</summary>
            <div className="gp-fields">
              <label>
                {t('Stack name pattern')}
                <input
                  maxLength={128}
                  value={d.namePattern ?? ''}
                  placeholder={d.kind === 'Offering' ? '{instance}' : '{instance}-{node}'}
                  onChange={(e) => set({ ...d, namePattern: e.target.value || undefined })}
                />
              </label>
              <label>
                {t('Display name pattern')}
                <input
                  maxLength={128}
                  value={d.displayPattern ?? ''}
                  placeholder={t('Instance display name')}
                  onChange={(e) => set({ ...d, displayPattern: e.target.value || undefined })}
                />
              </label>
            </div>
            <small>
              {t('Available placeholders ·')}{' '}
              {[
                '{instance}',
                '{node}',
                '{id}',
                ...(library?.contextKeys ?? []).map((k) => '{context.' + k + '}'),
              ].join(' · ')}
            </small>
          </details>
          {d.kind === 'Offering' ? (
            <>
              <h4>{t('Execution binding')}</h4>
              <label>
                {t('First sync and drift policy')}
                <select
                  value={d.reconciliation?.driftCheckMode ?? d.reconciliation?.mode ?? 'legacy'}
                  onChange={(e) => {
                    const v = e.target.value;
                    const next = { ...d };
                    if (v === 'legacy') {
                      delete next.outputs;
                      delete next.executionData;
                      delete next.allowedOverrides;
                      delete next.lifecycle;
                      delete next.wireProfile;
                      delete next.reconciliation;
                      next.apiVersion = 'portal.iacstack.io/v1alpha2';
                    } else {
                      next.apiVersion = 'portal.iacstack.io/v1alpha3';
                      next.wireProfile = 'native-json-v1';
                      next.lifecycle = { deletionPolicy: 'Retain' };
                      next.reconciliation =
                        v === 'OnDemand'
                          ? { mode: 'OnDemand' }
                          : v === 'Reconcile' || v === 'ReadOnly'
                            ? {
                                mode: 'Continuous',
                                driftCheckMode: v,
                                driftCheckInterval: d.reconciliation?.driftCheckInterval ?? '6h',
                              }
                            : { mode: 'Continuous' };
                    }
                    set(next);
                  }}
                >
                  <option value="legacy" disabled={!!d.wireProfile}>
                    {t('Legacy text')}
                  </option>
                  <option value="OnDemand">{t('OnDemand · register only')}</option>
                  <option value="Continuous">{t('Continuous · first sync can write')}</option>
                  <option value="ReadOnly">
                    {t('Continuous · first sync can write, inspect on schedule')}
                  </option>
                  <option value="Reconcile">
                    {t('Continuous · first sync can write, governed repair on schedule')}
                  </option>
                </select>
              </label>
              {d.reconciliation?.driftCheckMode && (
                <label>
                  {t('Check interval (s, m or h)')}
                  <input
                    value={d.reconciliation.driftCheckInterval ?? ''}
                    onChange={(e) =>
                      set({
                        ...d,
                        reconciliation: {
                          ...d.reconciliation!,
                          driftCheckInterval: e.target.value,
                        },
                      })
                    }
                  />
                </label>
              )}
              {d.wireProfile && (
                <p>
                  {d.reconciliation?.mode === 'OnDemand'
                    ? t('Registration only. An individual request starts work.')
                    : t(
                        'First sync can write. Review and authorization depend on the pinned workflow.',
                      )}{' '}
                  {t('Retain on deletion.')}
                </p>
              )}
              <p>
                {t(
                  'Choose a platform-approved source. Changes require Git review and a new catalog pin.',
                )}
              </p>
              {(data?.bindings.length ?? 0) > 8 && (
                <label>
                  {t('Find a binding')}
                  <input
                    type="search"
                    value={bindingFilter}
                    onChange={(e) => filterBindings(e.target.value)}
                    placeholder={t('Module, engine or workflow')}
                  />
                </label>
              )}
              <label>
                {t('Approved module and workflow')}
                <select
                  value={
                    data?.bindings.findIndex(
                      (b) => JSON.stringify(b) === JSON.stringify(d.source),
                    ) ?? -1
                  }
                  onChange={(e) =>
                    data && set({ ...d, source: data.bindings[Number(e.target.value)] })
                  }
                >
                  <option value={-1} disabled>
                    {t('Choose a binding…')}
                  </option>
                  {data?.bindings.map(
                    (v, i) =>
                      (JSON.stringify(v) === JSON.stringify(d.source) ||
                        [v.path, v.engine, v.workflow, v.repository, v.release, v.revision]
                          .join(' ')
                          .toLowerCase()
                          .includes(bindingFilter.trim().toLowerCase())) && (
                        <option key={i} value={i}>
                          {v.path} · {v.engine && v.engine + ' · '}
                          {v.workflow} · {v.release ?? v.revision.slice(0, 12)}
                        </option>
                      ),
                  )}
                </select>
              </label>
              <p>
                {d.source.repository} <code>{d.source.revision}</code>
              </p>
            </>
          ) : null}
        </div>
        <div className="of-inspector">
          {d.kind === 'Offering' ? (
            <>
              <section className="of-section of-inputs">
                <h4>
                  {t('Inputs')}{' '}
                  <span className="of-version">{Object.keys(d.schema.properties).length}</span>
                </h4>
                <SchemaEditor
                  native={!!d.wireProfile}
                  schema={d.schema}
                  update={(schema) =>
                    set({
                      ...d,
                      schema,
                      ...(d.allowedOverrides && { allowedOverrides: retainedOverrides(d, schema) }),
                      contexts:
                        d.contexts &&
                        Object.fromEntries(
                          Object.entries(d.contexts).filter(([k]) =>
                            Object.hasOwn(schema.properties, k),
                          ),
                        ),
                    })
                  }
                />
              </section>
              {d.wireProfile && <PublicationsEditor offering={d} update={set} />}
              {d.wireProfile &&
                (d.allowedOverrides ||
                  Object.values(d.schema.properties).some((p) => p.enum?.length)) && (
                  <details className="of-section of-overrides" open={invalidOverride || undefined}>
                    <summary>{t('Operational overrides · Optional')}</summary>
                    {invalidOverride && (
                      <p role="alert">{t('Review the override list before continuing.')}</p>
                    )}
                    <p>
                      {t(
                        'Request choices are configured in Inputs. Enable overrides only for separately authorized runs.',
                      )}
                    </p>
                    <fieldset>
                      <legend>{t('Expose enumerated inputs for individual requests')}</legend>
                      {Object.entries(d.schema.properties)
                        .filter(
                          ([k, v]) =>
                            d.allowedOverrides?.[k] ||
                            (v.enum?.length && !d.contexts?.[k] && !k.endsWith('_ref')),
                        )
                        .map(([k, p]) => (
                          <label key={k}>
                            <input
                              type="checkbox"
                              checked={!!d.allowedOverrides?.[k]}
                              disabled={
                                !d.allowedOverrides?.[k] &&
                                (!validChoices(p) || (p.enum?.length ?? 0) > 16)
                              }
                              onChange={(e) => {
                                const rules = { ...d.allowedOverrides };
                                if (e.target.checked) rules[k] = { enum: p.enum! };
                                else delete rules[k];
                                set({
                                  ...d,
                                  allowedOverrides: Object.keys(rules).length ? rules : undefined,
                                });
                              }}
                            />
                            {k} {t('· requires independent destination authorization')}
                            {(p.enum?.length ?? 0) > 16 && (
                              <small>
                                {t(
                                  'Only lists with at most 16 choices support operational overrides.',
                                )}
                              </small>
                            )}
                            {d.allowedOverrides?.[k] && (
                              <code>{d.allowedOverrides[k].enum.map(printable).join(', ')}</code>
                            )}
                          </label>
                        ))}
                    </fieldset>
                  </details>
                )}
              {!!library?.contextKeys?.length &&
                Object.keys(d.schema.properties).some((k) => !k.endsWith('_ref')) && (
                  <section className="of-section">
                    <h4>{t('Parameter bindings')}</h4>
                    <small>
                      {t(
                        'Context values come from the platform and cannot be changed by the requester.',
                      )}
                    </small>
                    <div className="gp-fields">
                      {Object.keys(d.schema.properties)
                        .filter((k) => !k.endsWith('_ref'))
                        .map((k) => (
                          <label key={k}>
                            {t('Binding for')} {k}
                            <select
                              aria-label={t('Binding for') + ' ' + k}
                              value={d.contexts?.[k] ?? ''}
                              onChange={(e) => {
                                const contexts = { ...d.contexts };
                                if (e.target.value) contexts[k] = e.target.value;
                                else delete contexts[k];
                                set({
                                  ...d,
                                  contexts: Object.keys(contexts).length ? contexts : undefined,
                                });
                              }}
                            >
                              <option value="">{t('Squad chooses')}</option>
                              {library.contextKeys?.map((c) => (
                                <option key={c} value={c}>
                                  {t('Context ·')} {c}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                    </div>
                  </section>
                )}
            </>
          ) : (
            <>
              <div className="ia-line of-toolbar">
                <button className="primary" disabled={d.stacks.length >= 12} onClick={add}>
                  <Plus /> {t('Add offerings')}
                </button>
                <span>{d.stacks.length} / 12 stacks</span>
              </div>
              {d.stacks.length ? (
                <Flow
                  nodes={d.stacks.map((n) => {
                    const o = modules[moduleKey(n.offering)];
                    return {
                      name: n.name,
                      label: moduleKey(n.offering),
                      meta: o,
                      dependsOn: n.dependsOn,
                      inputs: Object.entries(n.parameters).map(([key, b]) => ({
                        key,
                        ...('output' in b
                          ? { from: outputID(b.output), source: b.output.stack }
                          : {}),
                      })),
                      outputs: Object.keys(o.outputs ?? {}),
                    };
                  })}
                  selected={selected}
                  choose={(i) => {
                    select(i);
                    text(undefined);
                  }}
                />
              ) : (
                <p>{t('Add an offering to start connecting the steps.')}</p>
              )}

              {node && module && (
                <section className="gp-edit">
                  <h4>
                    {node.name} · {module.title} · {node.offering.version}
                  </h4>
                  <details className="of-pins">
                    <summary>{t('Source and version')}</summary>
                    <small>
                      {t('Offering SHA-256')} {node.offering.digest}
                    </small>
                    <p>
                      {module.source.path} · {module.source.engine && module.source.engine + ' · '}
                      {module.source.workflow} · {module.source.release ?? t('Pinned commit')}{' '}
                      <code>{module.source.revision}</code>
                    </p>
                    {module.outputs && (
                      <div className="of-section">
                        <strong>{t('Public outputs')}</strong>
                        <div className="ia-line">
                          {Object.entries(module.outputs).map(([key, out]) => (
                            <code key={key} title={out.description}>
                              {key} · {out.type}
                            </code>
                          ))}
                        </div>
                      </div>
                    )}
                  </details>
                  <div className="ia-line">
                    <label>
                      {t('Stack name')}
                      <input value={rename} onChange={(e) => text(e.target.value)} maxLength={26} />
                    </label>
                    <button
                      disabled={!valid(rename) || names.includes(rename)}
                      onClick={() => {
                        set({
                          ...d,
                          stacks: d.stacks.map((n) => ({
                            ...n,
                            name: n === node ? rename : n.name,
                            parameters: Object.fromEntries(
                              Object.entries(n.parameters).map(([k, b]) => [
                                k,
                                'output' in b && b.output.stack === node.name
                                  ? { output: { ...b.output, stack: rename } }
                                  : b,
                              ]),
                            ),
                            dependsOn: n.dependsOn.map((k) => (k === node.name ? rename : k)),
                          })),
                        });
                        text(undefined);
                      }}
                    >
                      {t('Rename')}
                    </button>
                    <button
                      disabled={d.stacks.some((n) => references(n, node.name))}
                      onClick={() => {
                        set({ ...d, stacks: d.stacks.filter((n) => n !== node) });
                        select(0);
                        text(undefined);
                      }}
                    >
                      <Trash2 /> {t('Remove stack')}
                    </button>
                  </div>

                  {d.stacks.some((n) => references(n, node.name)) && (
                    <small>{t('Disconnect downstream inputs before removing this stack.')}</small>
                  )}
                  <h4>{t('Depends on')}</h4>
                  {module.wireProfile && (
                    <p>
                      {t(
                        'Select earlier dependencies to use their matching outputs. Disconnect an input before removing its dependency.',
                      )}
                    </p>
                  )}
                  <div className="ia-line">
                    {Array.from(new Set([...names, ...node.dependsOn]))
                      .filter((k) => k !== node.name)
                      .map((k) => (
                        <label key={k}>
                          <input
                            type="checkbox"
                            disabled={
                              references(node, k) ||
                              (!node.dependsOn.includes(k) &&
                                (wouldCycle(d.stacks, node, k) ||
                                  d.stacks.some(
                                    (v) =>
                                      v.name === k &&
                                      modules[moduleKey(v.offering)]?.reconciliation?.mode ===
                                        'OnDemand',
                                  )))
                            }
                            checked={node.dependsOn.includes(k)}
                            onChange={(e) =>
                              change({
                                dependsOn: e.target.checked
                                  ? [...node.dependsOn, k]
                                  : node.dependsOn.filter((n) => n !== k),
                              })
                            }
                          />
                          {k}
                          {!names.includes(k) && ' ' + t('· missing')}
                        </label>
                      ))}
                  </div>
                  {d.stacks.some((n) => n.dependsOn.some((k) => !names.includes(k))) && (
                    <p role="alert">{t('Remove or replace missing dependencies.')}</p>
                  )}
                  <h4>{t('Inputs')}</h4>
                  <div className="of-binding of-head">
                    <span>{t('Parameter')}</span>
                    <span>{t('Value source')}</span>
                    <span>{t('Value')}</span>
                    <span>{t('Status')}</span>
                  </div>
                  {Object.entries(module.schema.properties).map(([k, p]) => {
                    const b = node.parameters[k];
                    const choices = outputChoices(d.stacks, modules, node, k);
                    const onlyOutput = outputOnly(p);
                    const write = (value: Binding) =>
                      change({ parameters: { ...node.parameters, [k]: value } });
                    return (
                      <div className="of-binding" key={k}>
                        <strong>
                          {k} <small>{p.type}</small>
                          {choices.length > 1 && (
                            <small>{t('Same type. Confirm the intended source.')}</small>
                          )}
                        </strong>

                        <select
                          disabled={!!module.contexts?.[k]}
                          aria-label={t('Binding for') + ' ' + k}
                          value={
                            'output' in b
                              ? 'output:' + outputID(b.output)
                              : 'expose' in b
                                ? 'expose'
                                : 'fixed' in b
                                  ? 'fixed'
                                  : 'context' in b
                                    ? 'context:' + b.context
                                    : 'shared' in b
                                      ? 'shared:' + b.shared
                                      : 'default'
                          }
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v.startsWith('output:')) {
                              const output = choices.find((o) => 'output:' + outputID(o) === v);
                              if (output) write({ output });
                              return;
                            }
                            write(
                              v === 'expose'
                                ? { expose: true }
                                : v === 'fixed'
                                  ? {
                                      fixed:
                                        p.default ??
                                        p.enum?.[0] ??
                                        (p.type === 'boolean'
                                          ? false
                                          : p.type === 'integer'
                                            ? (p.minimum ?? 0)
                                            : ''),
                                    }
                                  : v === 'default'
                                    ? { useDefault: true }
                                    : v.startsWith('context:')
                                      ? { context: v.slice(8) }
                                      : { shared: v.slice(7) },
                            );
                          }}
                        >
                          {choices.length > 0 && (
                            <optgroup label={t('Dependency outputs')}>
                              {choices.map((o) => (
                                <option key={outputID(o)} value={'output:' + outputID(o)}>
                                  {t('Output ·')} {outputID(o)}
                                  {o.name === k ? ' · ' + t('Name and type match') : ''}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <option value="expose">
                            {onlyOutput ? t('Connect an output…') : t('Squad chooses')}
                          </option>
                          {!onlyOutput && <option value="fixed">{t('Fixed')}</option>}
                          {(p.default !== undefined || !module.schema.required.includes(k)) && (
                            <option value="default">{t('Default or omit')}</option>
                          )}
                          {!onlyOutput &&
                            !k.endsWith('_ref') &&
                            (library
                              ? (library.contextKeys ?? [])
                              : p.type === 'string'
                                ? ['service', 'environment', 'owner']
                                : []
                            ).map((c) => (
                              <option key={c} value={'context:' + c}>
                                {t('Context ·')} {c}
                              </option>
                            ))}
                          {Object.entries(d.shared.properties)
                            .filter(([, f]) => f.type === p.type && !k.endsWith('_ref'))
                            .map(([s]) => (
                              <option key={s} value={'shared:' + s}>
                                {t('Shared ·')} {s}
                              </option>
                            ))}
                        </select>
                        {'fixed' in b ? (
                          <Input
                            name={k}
                            prop={p}
                            value={b.fixed}
                            write={(v) => write({ fixed: v ?? '' })}
                          />
                        ) : (
                          <code>
                            {'output' in b
                              ? outputID(b.output)
                              : 'context' in b
                                ? b.context
                                : 'shared' in b
                                  ? b.shared
                                  : p.default === undefined
                                    ? '—'
                                    : printable(p.default)}
                          </code>
                        )}
                        {missingOutputs.includes(node.name + '.' + k) ? (
                          <small className="of-invalid">
                            <CircleAlert /> {t('Connect an output…')}
                          </small>
                        ) : (
                          <small className="of-linked">
                            <CircleCheck />{' '}
                            {'output' in b
                              ? t('Linked')
                              : 'expose' in b
                                ? t('Exposed')
                                : 'fixed' in b
                                  ? t('Fixed')
                                  : 'useDefault' in b
                                    ? t('Default or omit')
                                    : t('Bound')}
                          </small>
                        )}
                        {onlyOutput && choices.length === 0 && (
                          <small className="of-wide">
                            {t('Choose an earlier dependency with a public')} {p.type}{' '}
                            {t('output.')}
                          </small>
                        )}
                      </div>
                    );
                  })}
                </section>
              )}
              <details className="of-section">
                <summary>
                  {t('Shared parameters ·')} {Object.keys(d.shared.properties).length}
                </summary>
                <SchemaEditor schema={d.shared} update={(shared) => set({ ...d, shared })} />
              </details>
            </>
          )}
        </div>
      </div>
      <div className="ia-line of-actions">
        {invalidSchema && (
          <p role="alert">{t('Check the allowed values and defaults before preview.')}</p>
        )}
        {missingOutput && (
          <p role="alert">
            {t('Connect')} {missingOutputs.join(', ')}{' '}
            {t('to matching dependency outputs or omit optional fields.')}
          </p>
        )}
      </div>
      {preview ? (
        <div className="of-section" ref={simulationRef}>
          <OrderForm
            library={library}
            key={JSON.stringify(d)}
            form={form}
            target={target}
            definition={d}
            base={base}
            call={call}
          />
        </div>
      ) : (
        <Review payload={payload} enabled={enabled} call={call} />
      )}
    </section>
  );
}
function Picker({
  uses,
  target,
  call,
  adding,
  choose,
  edit,
  cancel,
}: {
  target: Target;
  call: Call;
  adding: boolean;
  uses?: Entry;
  choose: (p: Entry[]) => void;
  edit?: boolean;
  cancel: () => void;
}) {
  const { t } = useLanguage();
  const [q, search] = useState(''),
    [text, apply] = useState(''),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState<Record<string, string>>({}),
    [selected, select] = useState<Entry>();
  const [expanded, expand] = useState(false);
  const [basket, pick] = useState<Entry[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const params = new URLSearchParams({
    q: text,
    page: String(page),
    ...filters,
    ...(adding ? { kind: 'Offering' } : {}),
    ...(uses ? { uses: uses.digest, kind: 'GoldenPath' } : {}),
  });
  const [revision, refresh] = useState(0);
  const { data, error } = useRead<Page>(call, route(target) + 'search?' + params, revision);
  // Keep the paging controls focusable while the new page is loading.
  const canGoBack = !!data && page > 1;
  const canGoForward = !!data && page * data.size < data.total;
  const detail = useRead<Detail>(call, selected ? lookup(target, selected) : '', 0);
  const facets = useRef<Page['facets']>({});
  useEffect(() => {
    if (data) facets.current = data.facets;
  }, [data]);
  return (
    <section>
      {uses && (
        <p role="status">
          <strong>
            {uses.title} · {uses.version}
          </strong>{' '}
          {t('requires an output from another offering. Choose a compatible Golden Path below.')}
        </p>
      )}
      {adding && (
        <div className="ia-line">
          <h3>{t('Add offerings')}</h3>
          <button onClick={cancel}>{t('Back to draft')}</button>
        </div>
      )}
      <div className="ia-line of-search">
        <label className="ia-search">
          <Search />
          <input
            maxLength={96}
            placeholder={t('Name, ID or description')}
            aria-label={t('Search offerings')}
            value={q}
            onChange={(e) => {
              const v = e.target.value;
              search(v);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => {
                apply(v);
                setPage(1);
              }, 245);
            }}
          />
        </label>
        {'catalog' in target && (
          <button
            type="button"
            onClick={() => {
              select(undefined);
              pick([]);
              facets.current = {};
              refresh((n) => n + 1);
            }}
          >
            {t('Refresh catalog')}
          </button>
        )}
        <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
          <SlidersHorizontal /> {t('Filters')}{' '}
          {Object.keys(filters).filter((k) => k !== 'sort').length || ''}
        </button>
        <label className="of-sort">
          <select
            aria-label={t('Sort by')}
            value={filters.sort ?? 'title'}
            onChange={(e) => {
              setFilters({ ...filters, sort: e.target.value });
              setPage(1);
            }}
          >
            <option value="title">{t('Sort by title')}</option>
            <option value="id">{t('Sort by ID')}</option>
            <option value="version">{t('Sort by version')}</option>
          </select>
        </label>
      </div>
      {expanded && (
        <div className="of-facets">
          {Object.entries({ ...(data?.facets ?? facets.current) })
            .filter(([k, items]) => items.length && (!(adding || uses) || k !== 'kind'))
            .map(([key, items]) => (
              <label key={key}>
                {t(key)}
                <select
                  aria-label={t('Filter') + ' ' + t(key)}
                  value={filters[key] ?? (key === 'sort' ? 'title' : '')}
                  onChange={(e) => {
                    const f = { ...filters };
                    if (e.target.value) f[key] = e.target.value;
                    else delete f[key];
                    setFilters(f);
                    setPage(1);
                  }}
                >
                  <option value="">{t('All')}</option>
                  {items.map((v) => (
                    <option key={v} value={v}>
                      {key === 'kind' ? t(v) : v}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          <button
            onClick={() => {
              setFilters(filters.sort ? { sort: filters.sort } : {});
              setPage(1);
            }}
          >
            {t('Clear filters')}
          </button>
        </div>
      )}
      <div aria-live="polite" className="ia-line of-pages">
        <p>
          {error
            ? t(error)
            : data
              ? data.total +
                (data.total === 1 ? ' ' + t('result') : ' ' + t('results')) +
                ' ' +
                t('· Page') +
                ' ' +
                page
              : t('Reading catalog…')}
          {adding ? ' · ' + basket.length + ' ' + t('selected') : ''}
        </p>
        <button
          aria-disabled={!canGoBack}
          aria-label={t('Previous results')}
          onClick={() => canGoBack && setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        <button
          aria-disabled={!canGoForward}
          aria-label={t('Next results')}
          onClick={() => canGoForward && setPage(page + 1)}
        >
          <ChevronRight />
        </button>
        {adding && (
          <button className="primary" disabled={!basket.length} onClick={() => choose(basket)}>
            <Plus /> {t('Add selected (')}
            {basket.length})
          </button>
        )}
      </div>
      {selected && (
        <section className="of-section">
          <div className="ia-line">
            <strong>{selected.title}</strong>
            {detail.data && <VersionBadges status={detail.data.lifecycle} />}
            <button onClick={() => select(undefined)}>{t('Close details')}</button>
          </div>
          <small>
            {selected.id} · {selected.digest}
          </small>
          {detail.error ? (
            <p role="alert">{t(detail.error)}</p>
          ) : detail.data ? (
            <>
              <p>{selected.description}</p>
              {detail.data.form.fields.map((f) => (
                <div key={f.name}>
                  <b>
                    {f.title} · {f.version}
                  </b>{' '}
                  {Object.entries(f.schema.properties)
                    .map(([k, v]) => k + ' (' + v.type + ')')
                    .join(', ') || t('Fixed values')}
                  {f.outputs && (
                    <p>
                      {t('Public outputs ·')}{' '}
                      {Object.entries(f.outputs)
                        .map(([k, o]) => k + ' (' + o.type + ')')
                        .join(', ')}
                    </p>
                  )}
                </div>
              ))}
              <details>
                <summary>{t('Parameter schema')}</summary>
                <pre>{JSON.stringify(detail.data.form, null, 2)}</pre>
              </details>
            </>
          ) : (
            <p>{t('Loading details…')}</p>
          )}
        </section>
      )}
      {data?.total === 0 && (
        <p>
          {edit && !adding && !text && Object.keys(filters).length === 0
            ? t('Create your first offering with New offering.')
            : uses && !text && !Object.keys(filters).some((k) => k !== 'sort')
              ? t(
                  'No compatible Golden Path is available for this version. Contact the platform team.',
                )
              : t('No matching items. Try another search or clear the filters.')}
        </p>
      )}
      {(['GoldenPath', 'Offering'] as const).map((kind) => {
        const entries = data?.items.filter((p) => p.kind === kind);
        if (!entries?.length) return null;
        const paths = kind === 'GoldenPath';
        return (
          <section key={kind} className="of-group">
            <h3>{paths ? 'Golden Paths' : t('Offerings')}</h3>
            <div className={paths ? 'of-cards' : 'of-rows'}>
              {entries.map((p) => {
                const active = basket.some((b) => b.digest === p.digest);
                return (
                  <article key={p.digest} className="of-item">
                    {paths ? <CatalogArt meta={p} /> : <CatalogIcon meta={p} />}
                    <div className="of-item-title">
                      <h4>{p.title}</h4>
                      <span className="of-version">{p.version}</span>{' '}
                      {p.deprecated && <span className="ia-badge warn">{t('Deprecated')}</span>}
                    </div>
                    <p>
                      {p.description ||
                        [p.technology, p.domain, p.category].filter(Boolean).join(' · ') ||
                        p.id}
                    </p>
                    <div className="of-item-actions">
                      {p.offeringCount && (
                        <small>
                          <Boxes /> {p.offeringCount}{' '}
                          {p.offeringCount === 1 ? t('offering') : t('offerings')}
                        </small>
                      )}
                      <button
                        aria-label={t('Inspect') + ' ' + moduleKey(p)}
                        onClick={() => select(p)}
                      >
                        {t('Details')}
                      </button>
                      {adding ? (
                        <button
                          aria-label={t('Select') + ' ' + moduleKey(p)}
                          aria-pressed={active}
                          className={active ? 'selected' : ''}
                          onClick={() =>
                            pick(
                              active ? basket.filter((x) => x.digest !== p.digest) : [...basket, p],
                            )
                          }
                        >
                          {active ? <Check /> : <Plus />}
                          {active ? t('Selected') : t('Select')}
                        </button>
                      ) : (
                        <button
                          className="primary"
                          aria-label={(edit ? t('Edit') + ' ' : t('Request') + ' ') + moduleKey(p)}
                          onClick={() => choose([p])}
                        >
                          {edit ? t('New version') : t('Request')}
                          <ArrowRight />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </section>
  );
}
export function CentralCatalog({ catalogs, call }: { catalogs: Library[]; call: Call }) {
  const { t } = useLanguage();
  const [id, select] = useState('');
  const catalog = catalogs.length === 1 ? catalogs[0] : catalogs.find((c) => c.id === id);
  return (
    <section className="gp of-library">
      <div className="gp-target of-scope">
        {catalogs.length > 1 ? (
          <label>
            {t('Catalog')}
            <select value={catalog?.id ?? ''} onChange={(e) => select(e.target.value)}>
              <option value="">{t('Choose a catalog…')}</option>
              {catalogs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.catalogName ?? c.id} {c.owner}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>
            {t('Catalog ·')} {catalog?.catalogName ?? catalog?.id} {catalog?.owner}
          </strong>
        )}
        {catalog?.repository && (
          <span>
            {catalog.repository} · {catalog.branch}
          </span>
        )}
      </div>
      {catalog && (
        <OfferingCatalog
          key={catalog.id}
          call={call}
          library={catalog}
          design={catalog.mode === 'design'}
        />
      )}
    </section>
  );
}
export function OfferingCatalog({
  group,
  library,
  call,
  design,
}: {
  group?: Group;
  library?: Library;
  call: Call;
  design: boolean;
}) {
  const { t } = useLanguage();
  const target: Target = library
    ? { catalog: library.id }
    : { cluster: group!.cluster, namespace: group!.namespace };
  const [draft, set] = useState<Offering | Path>(),
    [base, from] = useState<Ref>(),
    [modules, cache] = useState<Record<string, Offering>>({}),
    [adding, select] = useState(false),
    [uses, showPaths] = useState<Entry>(),
    [selection, open] = useState<{ pin: Entry; detail: Detail }>(),
    [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function choose(entries: Entry[]) {
    if (!entries.length) return;
    wait(true);
    fail('');
    try {
      if (adding && draft?.kind === 'GoldenPath' && draft.stacks.length + entries.length > 12)
        throw Error();
      const resolved: Detail[] = [];
      for (const e of entries) resolved.push((await call(lookup(target, e))) as Detail);
      if (!mounted.current) return;
      const first = resolved[0],
        p = pin(entries[0]);
      if (!design) {
        if (
          p.kind === 'Offering' &&
          first.form.fields.some((n) =>
            n.schema.required.some((key) => outputOnly(n.schema.properties[key])),
          )
        ) {
          showPaths(entries[0]);
          return;
        }
        showPaths(undefined);
        open({ pin: entries[0], detail: first });
        return;
      }
      if (adding && draft?.kind === 'GoldenPath') {
        const nodes = [...draft.stacks],
          items = { ...modules };
        for (const [i, v] of resolved.entries()) {
          const o = v.definition;
          if (!o || o.kind !== 'Offering') throw Error();
          let name = o.id,
            count = 1;
          while (nodes.some((n) => n.name === name)) name = o.id.slice(0, 22) + '-' + ++count;
          items[moduleKey(o)] = o;
          nodes.push({
            name,
            offering: pin(entries[i]),
            parameters: Object.fromEntries(
              Object.keys(o.schema.properties).map((k) => [
                k,
                o.contexts?.[k]
                  ? { context: o.contexts[k] }
                  : outputOnly(o.schema.properties[k]) && !o.schema.required.includes(k)
                    ? { useDefault: true as const }
                    : { expose: true as const },
              ]),
            ),
            dependsOn: [],
          });
        }
        set({
          ...draft,
          apiVersion: Object.values(items).some((o) => o.wireProfile)
            ? 'portal.iacstack.io/v1alpha3'
            : draft.apiVersion,
          stacks: nodes,
        });
        cache(items);
        select(false);
        return;
      }
      if (!first.definition) throw Error();
      from(p);
      cache(moduleMap(first.modules ?? []));
      set({ ...first.definition, version: 'v' + (Number(p.version.slice(1)) + 1) });
    } catch {
      fail('Selection unavailable. Check access, version pins and the 12-stack limit.');
    } finally {
      wait(false);
    }
  }

  function reset() {
    set(undefined);
    select(false);
    from(undefined);
    open(undefined);
    showPaths(undefined);
    cache({});
    fail('');
  }
  return (
    <div className="of-catalog">
      {(draft || selection || uses) && !adding && (
        <button className="of-back" disabled={busy} onClick={reset}>
          <ChevronLeft /> {t('Back to catalog')}
        </button>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {busy ? (
        <p role="status">{t('Checking pinned definitions…')}</p>
      ) : selection ? (
        <>
          <div className="ia-line of-selection">
            <h2>{selection.pin.title}</h2>
            <VersionBadges status={selection.detail.lifecycle} />
          </div>
          <OrderForm
            library={library}
            selected={pin(selection.pin)}
            entry={selection.pin}
            target={target}
            call={call}
            form={selection.detail.form}
          />
        </>
      ) : draft && !adding ? (
        <Designer
          library={library}
          d={draft}
          set={set}
          modules={modules}
          base={base}
          target={target}
          call={call}
          add={() => select(true)}
        />
      ) : (
        <>
          {design && !adding && (
            <div className="ia-line">
              <button
                onClick={() =>
                  set({
                    ...blank,
                    kind: 'Offering',
                    source: { repository: '', workflow: '', path: '', revision: '' },
                    schema: empty(),
                  })
                }
              >
                <Boxes /> {t('New offering')}
              </button>
              <button
                className="primary"
                onClick={() => set({ ...blank, kind: 'GoldenPath', shared: empty(), stacks: [] })}
              >
                <Layers3 /> {t('New Golden Path')}
              </button>
            </div>
          )}
          <Picker
            key={uses?.digest}
            uses={uses}
            edit={design}
            call={call}
            target={target}
            adding={adding}
            choose={choose}
            cancel={() => {
              select(false);
              fail('');
            }}
          />
        </>
      )}
    </div>
  );
}
