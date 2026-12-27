import { RE2JS } from 're2js';
import type { Library } from './model.js';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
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

type Value = string | number | boolean | Value[] | { [key: string]: Value };
type Property = {
  type: 'string' | 'integer' | 'boolean' | 'array' | 'object';
  title?: string;
  description?: string;
  enum?: Value[];
  default?: Value;
  minimum?: number;
  maximum?: number;
  pattern?: string;
};
type Schema = {
  type: 'object';
  additionalProperties: false;
  properties: Record<string, Property>;
  required: string[];
};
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
type Entry = Ref & Meta & { deprecated?: boolean };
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
  return stacks.slice(0, stacks.indexOf(node)).flatMap((n) => {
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
  });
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
  const [name, setName] = useState(''),
    [type, setType] = useState<Property['type']>('string');
  const outputs = offering.outputs ?? {};
  return (
    <section className="of-section of-schema">
      <h4>Public outputs</h4>
      <p>
        Declare the JSON type returned by the workflow. Only publish non-sensitive values. Other
        stacks can use these outputs after a successful run.
      </p>
      {Object.entries(outputs).map(([key, o]) => (
        <div className="ia-line of-field" key={key}>
          <strong>{key}</strong>
          <code>{o.type}</code>
          <span>{o.description}</span>
          <button
            aria-label={'Remove output ' + key}
            onClick={() => {
              const next = { ...outputs };
              delete next[key];
              update({ ...offering, outputs: Object.keys(next).length ? next : undefined });
            }}
          >
            <Trash2 /> Remove
          </button>
        </div>
      ))}
      <div className="ia-line">
        <label>
          Output name
          <input
            maxLength={32}
            value={name}
            placeholder="subnet_id"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Output type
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
          Add output
        </button>
      </div>
      {name && !publicKey(name) && (
        <small role="alert">Choose a public, non-sensitive output name.</small>
      )}
      <details>
        <summary>Public execution metadata · Optional</summary>
        <label>
          Environment variable names · comma separated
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
          Informational only. The workflow must opt in to collection. These values cannot supply
          inputs.
        </small>
      </details>
    </section>
  );
}
function Input({
  name,
  prop,
  value,
  write,
  required,
  invalid,
}: {
  name: string;
  prop: Property;
  value?: Value;
  write: (v: Value | undefined) => void;
  required?: boolean;
  invalid?: boolean;
}) {
  const choices = prop.enum ?? (prop.type === 'boolean' ? [true, false] : undefined);
  const label = prop.title || name;
  return (
    <label>
      {label}
      {required ? ' *' : ''}
      {invalid && <small role="alert">Check the allowed value and limits.</small>}
      {choices ? (
        <select
          aria-label={name}
          aria-invalid={invalid}
          aria-required={required}
          value={
            value === undefined
              ? ''
              : choices.findIndex((x) => JSON.stringify(x) === JSON.stringify(value))
          }
          onChange={(e) =>
            write(e.target.value === '' ? undefined : choices[Number(e.target.value)])
          }
        >
          <option value="">
            {prop.default !== undefined ? 'Default · ' + String(prop.default) : 'Choose…'}
          </option>
          {choices.map((v, i) => (
            <option key={i} value={i}>
              {typeof v === 'object' ? JSON.stringify(v) : String(v)}
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label={name}
          aria-invalid={invalid}
          aria-required={required}
          type={prop.type === 'integer' ? 'number' : 'text'}
          step={prop.type === 'integer' ? 1 : undefined}
          min={prop.minimum}
          max={prop.maximum}
          maxLength={128}
          placeholder={prop.default !== undefined ? 'Default · ' + String(prop.default) : undefined}
          value={value === undefined ? '' : String(value)}
          onChange={(e) =>
            write(
              e.target.value === ''
                ? undefined
                : prop.type === 'integer'
                  ? e.target.valueAsNumber
                  : e.target.value,
            )
          }
        />
      )}
      <small>
        {[
          prop.description,
          prop.pattern,
          prop.minimum !== undefined ? 'Min ' + prop.minimum : '',
          prop.maximum !== undefined ? 'Max ' + prop.maximum : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </label>
  );
}
export function VersionBadges({ status }: { status: Detail['lifecycle'] }) {
  return (
    <span className="ia-line">
      <strong>{status.version}</strong>
      {status.newer && <span className="ia-badge live">New version available</span>}
      {status.deprecated === true ? (
        <span className="ia-badge warn">Deprecated</span>
      ) : status.deprecated === null ? (
        <small>Deprecation unknown</small>
      ) : null}
    </span>
  );
}
function fits(p: Property, v: Value) {
  if (p.type === 'array' || p.type === 'object')
    return !!p.enum?.some((x) => JSON.stringify(x) === JSON.stringify(v));
  if (p.enum && !p.enum.includes(v)) return false;
  if (p.type === 'boolean') return typeof v === 'boolean';
  if (p.type === 'integer')
    return (
      typeof v === 'number' &&
      Number.isSafeInteger(v) &&
      v >= (p.minimum ?? Number.MIN_SAFE_INTEGER) &&
      v <= (p.maximum ?? Number.MAX_SAFE_INTEGER)
    );
  if (
    typeof v !== 'string' ||
    v.length > 128 ||
    !/^[A-Za-z0-9][A-Za-z0-9_./:@# -]*$/.test(v) ||
    v.includes('..') ||
    v.includes('://') ||
    /^(?:AKIA|ASIA|gh[pousr]_|glpat-|Bearer |-----BEGIN)/i.test(v)
  )
    return false;
  try {
    return !p.pattern || (p.pattern.length <= 96 && RE2JS.compile(p.pattern).matches(v));
  } catch {
    return false;
  }
}
function OrderForm({
  library,
  form,
  call,
  target,
  definition,
  base,
  selected,
}: {
  form: Form;
  call: Call;
  target: Target;
  library?: Library;
  definition?: Path | Offering;
  base?: Ref;
  selected?: Ref;
}) {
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
                ? 'Requires a Golden Path with a dependency output.'
                : 'Omitted unless connected in a Golden Path.'}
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
            invalid={invalid}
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
  return (
    <section className="of-order">
      <h3>{sample ? 'Preview as squad · Simulation' : 'Request infrastructure'}</h3>
      {sample && <p>Sample inputs in your design scope. No task, proposal or apply.</p>}
      {library && !sample && (
        <div className="gp-target">
          {destinations.length > 1 && (
            <label>
              Destination
              <select value={chosen} onChange={(e) => choose(e.target.value)}>
                <option value="">Choose a destination…</option>
                {destinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} · {d.cluster}/{d.namespace}
                  </option>
                ))}
              </select>
            </label>
          )}
          {destination && (
            <strong>
              {destination.repository} · {destination.branch} · {destination.root}/
              {destination.cluster}/{destination.namespace}
            </strong>
          )}
        </div>
      )}
      <label>
        {library ? 'Instance name' : 'Service name'}
        <input
          maxLength={26}
          value={service}
          placeholder={library ? 'my-instance' : 'payment-web'}
          onChange={(e) => setService(e.target.value)}
        />
      </label>
      {form.shared && Object.keys(form.shared.properties).length > 0 && (
        <>
          <h4>Shared parameters</h4>
          {group('shared', form.shared)}
        </>
      )}
      {form.fields.map((n) => (
        <div className="of-section" key={n.name}>
          <h4>
            {n.name} · {n.title} <small>{n.version}</small>
          </h4>
          <small>
            {n.dependsOn.length ? 'After ' + n.dependsOn.join(', ') : 'No dependencies'}
          </small>
          {n.reconciliation && (
            <p>
              {n.reconciliation.mode === 'OnDemand'
                ? 'Idle on registration. Only an individual request can start work.'
                : 'Initial sync may write.'}
              {n.reconciliation.driftCheckMode &&
                ' ' +
                  n.reconciliation.driftCheckMode +
                  ' every ' +
                  n.reconciliation.driftCheckInterval +
                  '.'}
              {n.reconciliation.driftCheckMode === 'Reconcile' &&
                ' Check the repair window and review policy before submission.'}
            </p>
          )}
          {group(n.name, n.schema)}
        </div>
      ))}
      {sample ? (
        <>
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
            <Eye /> Simulate manifests
          </button>
          {result?.key === key &&
            (result.error ? (
              <p role="alert">{result.error}</p>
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
        <Review call={call} enabled={complete} payload={payload} />
      )}
    </section>
  );
}
function Choices({
  values,
  write,
  kind,
}: {
  values?: Value[];
  write: (values: Value[]) => void;
  kind: Property['type'];
}) {
  const [text, set] = useState(JSON.stringify(values ?? []));
  const [invalid, mark] = useState(false);
  return (
    <label>
      Allowed {kind} values · JSON list
      <textarea
        value={text}
        aria-invalid={invalid}
        onChange={(e) => {
          set(e.target.value);
          try {
            const v: unknown = JSON.parse(e.target.value);
            if (
              !Array.isArray(v) ||
              !v.length ||
              v.length > 16 ||
              v.some((x) => !x || typeof x !== 'object' || (kind === 'array') !== Array.isArray(x))
            )
              throw Error();
            write(v);
            mark(false);
          } catch {
            mark(true);
            write([]);
          }
        }}
      />
      {invalid && <span role="alert">Enter 1–16 matching JSON choices before preview.</span>}
    </label>
  );
}
function SchemaEditor({
  schema,
  update,
  native = false,
}: {
  schema: Schema;
  update: (s: Schema) => void;
  native?: boolean;
}) {
  const [draft, setDraft] = useState(''),
    [type, setType] = useState<Property['type']>('string');
  const names = Object.keys(schema.properties);
  return (
    <div className="of-schema">
      <div className="ia-line">
        <label>
          Field key
          <input
            value={draft}
            maxLength={32}
            placeholder="instance_type"
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <label>
          Field type
          <select value={type} onChange={(e) => setType(e.target.value as Property['type'])}>
            <option>string</option>
            <option>integer</option>
            <option>boolean</option>
            {native && (
              <>
                <option>array</option>
                <option>object</option>
              </>
            )}
          </select>
        </label>
        <button
          disabled={
            names.length >= 32 ||
            !/^[a-z][a-z0-9_]{0,31}$/.test(draft) ||
            draft in schema.properties
          }
          onClick={() => {
            update({ ...schema, properties: { ...schema.properties, [draft]: { type } } });
            setDraft('');
          }}
        >
          <Plus />
          Add field
        </button>
      </div>
      {Object.entries(schema.properties).map(([k, p]) => {
        const write = (change: Partial<Property>) =>
          update({ ...schema, properties: { ...schema.properties, [k]: { ...p, ...change } } });
        return (
          <details key={k} className="of-section">
            <summary>
              {k} · {p.type}
              {schema.required.includes(k) ? ' · Required' : ''}
            </summary>
            <div className="gp-fields">
              <label>
                Title
                <input
                  value={p.title ?? ''}
                  onChange={(e) => write({ title: e.target.value || undefined })}
                />
              </label>
              <label>
                Description
                <input
                  value={p.description ?? ''}
                  onChange={(e) => write({ description: e.target.value || undefined })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={schema.required.includes(k)}
                  onChange={(e) =>
                    update({
                      ...schema,
                      required: e.target.checked
                        ? [...schema.required, k]
                        : schema.required.filter((x) => x !== k),
                    })
                  }
                />{' '}
                Required
              </label>
              {p.type === 'string' ? (
                <label>
                  Pattern
                  <input
                    maxLength={96}
                    value={p.pattern ?? ''}
                    onChange={(e) => write({ pattern: e.target.value || undefined })}
                  />
                </label>
              ) : p.type === 'integer' ? (
                (['minimum', 'maximum'] as const).map((n) => (
                  <label key={n}>
                    {n}
                    <input
                      type="number"
                      value={p[n] ?? ''}
                      onChange={(e) =>
                        write({ [n]: e.target.value === '' ? undefined : e.target.valueAsNumber })
                      }
                    />
                  </label>
                ))
              ) : null}
              {p.type === 'object' || p.type === 'array' ? (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={!p.enum}
                      onChange={(e) => write({ enum: e.target.checked ? undefined : [] })}
                    />{' '}
                    Use a dependency output without predefined choices
                  </label>
                  {p.enum && (
                    <Choices kind={p.type} values={p.enum} write={(v) => write({ enum: v })} />
                  )}
                </>
              ) : (
                <>
                  <label>
                    Allowed values · comma separated
                    <input
                      defaultValue={p.enum?.join(', ') ?? ''}
                      onChange={(e) =>
                        write({
                          enum: e.target.value
                            ? e.target.value
                                .split(',')
                                .map((v) => v.trim())
                                .map((v) =>
                                  p.type === 'integer' && /^-?\d+$/.test(v)
                                    ? Number(v)
                                    : p.type === 'boolean' && ['true', 'false'].includes(v)
                                      ? v === 'true'
                                      : v,
                                )
                            : undefined,
                        })
                      }
                    />
                  </label>
                  <Input
                    name={k + ' default'}
                    prop={{ ...p, title: undefined, default: undefined }}
                    value={p.default}
                    write={(v) => write({ default: v })}
                  />
                </>
              )}
            </div>
            <button
              onClick={() =>
                update({
                  ...schema,
                  properties: Object.fromEntries(
                    Object.entries(schema.properties).filter(([n]) => n !== k),
                  ),
                  required: schema.required.filter((n) => n !== k),
                })
              }
            >
              <Trash2 /> Remove field
            </button>
          </details>
        );
      })}
    </div>
  );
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
  const [selected, select] = useState(0),
    [preview, simulate] = useState(false);
  const [edited, text] = useState<string>();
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
  const enabled =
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
    <section>
      <div className="ia-line">
        <h3>{d.kind === 'Offering' ? 'Offering editor' : 'Golden Path builder'}</h3>
        {base && (
          <small>
            New version from {moduleKey(base)} · {base.digest.slice(0, 12)}
          </small>
        )}
      </div>
      <div className="gp-fields">
        {(['id', 'version', 'title', 'description'] as const).map((k) => (
          <label key={k}>
            {k === 'id' ? 'ID' : k[0].toUpperCase() + k.slice(1)}
            <input
              disabled={k === 'id' && !!base}
              maxLength={k === 'description' ? 240 : k === 'title' ? 64 : 26}
              value={d[k] ?? ''}
              onChange={(e) =>
                set({
                  ...d,
                  [k]: e.target.value || (['version', 'id', 'title'].includes(k) ? '' : undefined),
                })
              }
            />
          </label>
        ))}
      </div>
      <details className="of-section">
        <summary>Catalog details · Optional</summary>
        <div className="gp-fields">
          {(['category', 'technology', 'domain', 'owner'] as const).map((k) => (
            <label key={k}>
              {k}
              <input
                value={d[k] ?? ''}
                maxLength={26}
                onChange={(e) =>
                  set({
                    ...d,
                    [k]:
                      e.target.value || (['version', 'id', 'title'].includes(k) ? '' : undefined),
                  })
                }
              />
            </label>
          ))}
          <label>
            Tags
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
        <summary>Instance naming · Optional</summary>
        <div className="gp-fields">
          <label>
            Stack name pattern
            <input
              maxLength={128}
              value={d.namePattern ?? ''}
              placeholder={d.kind === 'Offering' ? '{instance}' : '{instance}-{node}'}
              onChange={(e) => set({ ...d, namePattern: e.target.value || undefined })}
            />
          </label>
          <label>
            Display name pattern
            <input
              maxLength={128}
              value={d.displayPattern ?? ''}
              placeholder="Instance display name"
              onChange={(e) => set({ ...d, displayPattern: e.target.value || undefined })}
            />
          </label>
        </div>
        <small>
          Available placeholders ·{' '}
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
          <h4>Execution binding</h4>
          <label>
            First sync and drift policy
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
                Legacy text
              </option>
              <option value="OnDemand">OnDemand · register only</option>
              <option value="Continuous">Continuous · first sync can write</option>
              <option value="ReadOnly">
                Continuous · first sync can write, inspect on schedule
              </option>
              <option value="Reconcile">
                Continuous · first sync can write, governed repair on schedule
              </option>
            </select>
          </label>
          {d.reconciliation?.driftCheckMode && (
            <label>
              Check interval (s, m or h)
              <input
                value={d.reconciliation.driftCheckInterval ?? ''}
                onChange={(e) =>
                  set({
                    ...d,
                    reconciliation: { ...d.reconciliation!, driftCheckInterval: e.target.value },
                  })
                }
              />
            </label>
          )}
          {d.wireProfile && (
            <p>
              {d.reconciliation?.mode === 'OnDemand'
                ? 'Registration only. An individual request starts work.'
                : 'First sync can write. Review and authorization depend on the pinned workflow.'}{' '}
              Retain on deletion.
            </p>
          )}
          <p>
            Choose a platform-approved source. Changes require Git review and a new catalog pin.
          </p>
          {(data?.bindings.length ?? 0) > 8 && (
            <label>
              Find a binding
              <input
                type="search"
                value={bindingFilter}
                onChange={(e) => filterBindings(e.target.value)}
                placeholder="Module, engine or workflow"
              />
            </label>
          )}
          <label>
            Approved module and workflow
            <select
              value={
                data?.bindings.findIndex((b) => JSON.stringify(b) === JSON.stringify(d.source)) ??
                -1
              }
              onChange={(e) => data && set({ ...d, source: data.bindings[Number(e.target.value)] })}
            >
              <option value={-1} disabled>
                Choose a binding…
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
          {d.wireProfile && (
            <fieldset>
              <legend>Expose enumerated inputs for individual requests</legend>
              {Object.entries(d.schema.properties)
                .filter(([k, v]) => v.enum?.length && !d.contexts?.[k])
                .map(([k, p]) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={!!d.allowedOverrides?.[k]}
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
                    {k} · requires independent destination authorization
                  </label>
                ))}
            </fieldset>
          )}
          {d.wireProfile && <PublicationsEditor offering={d} update={set} />}
          <h4>Parameters</h4>
          <SchemaEditor
            native={!!d.wireProfile}
            schema={d.schema}
            update={(schema) =>
              set({
                ...d,
                schema,
                contexts:
                  d.contexts &&
                  Object.fromEntries(
                    Object.entries(d.contexts).filter(([k]) => Object.hasOwn(schema.properties, k)),
                  ),
              })
            }
          />
          {!!library?.contextKeys?.length &&
            Object.keys(d.schema.properties).some((k) => !k.endsWith('_ref')) && (
              <section className="of-section">
                <h4>Parameter bindings</h4>
                <small>
                  Context values come from the platform and cannot be changed by the requester.
                </small>
                <div className="gp-fields">
                  {Object.keys(d.schema.properties)
                    .filter((k) => !k.endsWith('_ref'))
                    .map((k) => (
                      <label key={k}>
                        Binding for {k}
                        <select
                          aria-label={'Binding for ' + k}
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
                          <option value="">Squad chooses</option>
                          {library.contextKeys?.map((c) => (
                            <option key={c} value={c}>
                              Context · {c}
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
          <div className="ia-line">
            <button disabled={d.stacks.length >= 12} onClick={add}>
              <Plus /> Add offerings
            </button>
            <span>{d.stacks.length} / 12 stacks</span>
          </div>
          <div className="of-graph" aria-label="Stack dependencies">
            {d.stacks.map((n, i) => (
              <button
                key={n.name}
                aria-pressed={selected === i}
                className={selected === i ? 'selected' : ''}
                onClick={() => {
                  select(i);
                  text(undefined);
                }}
              >
                <strong>{n.name}</strong>
                <small>{moduleKey(n.offering)}</small>
                <small>
                  {n.dependsOn.length ? 'After ' + n.dependsOn.join(', ') : 'No dependencies'}
                </small>
                {Object.entries(n.parameters).map(
                  ([k, b]) =>
                    'output' in b && (
                      <small key={k}>
                        {outputID(b.output)} → {k}
                      </small>
                    ),
                )}
              </button>
            ))}
          </div>
          <details className="of-section">
            <summary>Shared parameters · {Object.keys(d.shared.properties).length}</summary>
            <SchemaEditor schema={d.shared} update={(shared) => set({ ...d, shared })} />
          </details>
          {node && module && (
            <section className="gp-edit">
              <h4>
                {node.name} · {module.title} · {node.offering.version}
              </h4>
              <small>Offering SHA-256 {node.offering.digest}</small>
              <p>
                {module.source.path} · {module.source.engine && module.source.engine + ' · '}
                {module.source.workflow} · {module.source.release ?? 'Pinned commit'}{' '}
                <code>{module.source.revision}</code>
              </p>
              <div className="ia-line">
                <label>
                  Stack name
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
                  Rename
                </button>
                <button
                  disabled={d.stacks.some((n) => references(n, node.name))}
                  onClick={() => {
                    set({ ...d, stacks: d.stacks.filter((n) => n !== node) });
                    select(0);
                    text(undefined);
                  }}
                >
                  <Trash2 /> Remove stack
                </button>
              </div>
              {module.outputs && (
                <div className="of-section">
                  <strong>Public outputs</strong>
                  <div className="ia-line">
                    {Object.entries(module.outputs).map(([key, out]) => (
                      <code key={key} title={out.description}>
                        {key} · {out.type}
                      </code>
                    ))}
                  </div>
                </div>
              )}
              {d.stacks.some((n) => references(n, node.name)) && (
                <small>Disconnect downstream inputs before removing this stack.</small>
              )}
              <h4>Depends on</h4>
              {module.wireProfile && (
                <p>
                  Select earlier dependencies to use their matching outputs. Disconnect an input
                  before removing its dependency.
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
                      {!names.includes(k) && ' · missing'}
                    </label>
                  ))}
              </div>
              {d.stacks.some((n) => n.dependsOn.some((k) => !names.includes(k))) && (
                <p role="alert">Remove or replace missing dependencies.</p>
              )}
              <h4>Parameters</h4>
              {Object.entries(module.schema.properties).map(([k, p]) => {
                const b = node.parameters[k];
                const choices = outputChoices(d.stacks, modules, node, k);
                const onlyOutput = outputOnly(p);
                const write = (value: Binding) =>
                  change({ parameters: { ...node.parameters, [k]: value } });
                return (
                  <div className="ia-line of-field" key={k}>
                    <strong>
                      {k} <small>{p.type}</small>
                    </strong>
                    {onlyOutput && choices.length === 0 && (
                      <small>Choose an earlier dependency with a public {p.type} output.</small>
                    )}
                    <select
                      disabled={!!module.contexts?.[k]}
                      aria-label={'Binding for ' + k}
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
                        <optgroup label="Dependency outputs">
                          {choices.map((o) => (
                            <option key={outputID(o)} value={'output:' + outputID(o)}>
                              Output · {outputID(o)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="expose">
                        {onlyOutput ? 'Connect an output…' : 'Squad chooses'}
                      </option>
                      {!onlyOutput && <option value="fixed">Fixed</option>}
                      {(p.default !== undefined || !module.schema.required.includes(k)) && (
                        <option value="default">Default or omit</option>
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
                            Context · {c}
                          </option>
                        ))}
                      {Object.entries(d.shared.properties)
                        .filter(([, f]) => f.type === p.type && !k.endsWith('_ref'))
                        .map(([s]) => (
                          <option key={s} value={'shared:' + s}>
                            Shared · {s}
                          </option>
                        ))}
                    </select>
                    {'fixed' in b && (
                      <Input
                        name={k}
                        prop={p}
                        value={b.fixed}
                        write={(v) => write({ fixed: v ?? '' })}
                      />
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </>
      )}
      <div className="ia-line">
        {missingOutput && (
          <p role="alert">
            Connect {missingOutputs.join(', ')} to matching dependency outputs or omit optional
            fields.
          </p>
        )}
        <button disabled={!d.id || (missingOutput && !preview)} onClick={() => simulate(!preview)}>
          <Eye />
          {preview ? 'Close simulation' : 'Preview as squad'}
        </button>
      </div>
      {preview ? (
        <OrderForm
          library={library}
          key={JSON.stringify(d)}
          form={form}
          target={target}
          definition={d}
          base={base}
          call={call}
        />
      ) : (
        <Review payload={payload} enabled={enabled} call={call} />
      )}
    </section>
  );
}
function Picker({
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
  choose: (p: Entry[]) => void;
  edit?: boolean;
  cancel: () => void;
}) {
  const [q, search] = useState(''),
    [text, apply] = useState(''),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState<Record<string, string>>({}),
    [selected, select] = useState<Entry>();
  const [basket, pick] = useState<Entry[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const params = new URLSearchParams({
    q: text,
    page: String(page),
    ...filters,
    ...(adding ? { kind: 'Offering' } : {}),
  });
  const { data, error } = useRead<Page>(call, route(target) + 'search?' + params, 0);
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
      <div className="ia-line">
        <h3>{adding ? 'Add offerings' : 'Approved catalog'}</h3>
        {adding && <button onClick={cancel}>Back to draft</button>}
      </div>
      <div className="ia-line of-search">
        <label className="ia-search">
          <Search />
          <input
            placeholder="Name, ID or description"
            aria-label="Search offerings"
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
        {Object.entries({ ...(data?.facets ?? facets.current), sort: ['title', 'id', 'version'] })
          .filter(([k, items]) => items.length && (!adding || k !== 'kind'))
          .map(([key, items]) => (
            <label key={key}>
              {key}
              <select
                aria-label={'Filter ' + key}
                value={filters[key] ?? (key === 'sort' ? 'title' : '')}
                onChange={(e) => {
                  const f = { ...filters };
                  if (e.target.value) f[key] = e.target.value;
                  else delete f[key];
                  setFilters(f);
                  setPage(1);
                }}
              >
                {key !== 'sort' && <option value="">All</option>}
                {items.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
      <div aria-live="polite" className="ia-line">
        <p>
          {error ??
            (data
              ? data.total + (data.total === 1 ? ' result' : ' results') + ' · Page ' + page
              : 'Reading catalog…')}
          {adding ? ' · ' + basket.length + ' selected' : ''}
        </p>
        <button
          aria-disabled={!canGoBack}
          aria-label="Previous results"
          onClick={() => canGoBack && setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        <button
          aria-disabled={!canGoForward}
          aria-label="Next results"
          onClick={() => canGoForward && setPage(page + 1)}
        >
          <ChevronRight />
        </button>
        {adding && (
          <button className="primary" disabled={!basket.length} onClick={() => choose(basket)}>
            <Plus /> Add selected ({basket.length})
          </button>
        )}
      </div>
      {selected && (
        <section className="of-section">
          <div className="ia-line">
            <strong>{selected.title}</strong>
            {detail.data && <VersionBadges status={detail.data.lifecycle} />}
            <button onClick={() => select(undefined)}>Close details</button>
          </div>
          <small>
            {selected.id} · {selected.digest}
          </small>
          {detail.error ? (
            <p role="alert">{detail.error}</p>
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
                    .join(', ') || 'Fixed values'}
                  {f.outputs && (
                    <p>
                      Public outputs ·{' '}
                      {Object.entries(f.outputs)
                        .map(([k, o]) => k + ' (' + o.type + ')')
                        .join(', ')}
                    </p>
                  )}
                </div>
              ))}
              <details>
                <summary>Parameter schema</summary>
                <pre>{JSON.stringify(detail.data.form, null, 2)}</pre>
              </details>
            </>
          ) : (
            <p>Loading details…</p>
          )}
        </section>
      )}
      <div className="of-cards">
        {data?.items.map((p) => {
          const active = basket.some((b) => b.digest === p.digest);
          return (
            <article key={p.digest} className="of-section">
              <small>
                {[p.kind === 'Offering' ? 'Offering' : 'Golden Path', p.technology, p.domain]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <h4>{p.title}</h4>
              <small>
                {moduleKey(p)} {p.deprecated && ' · Deprecated'}
              </small>
              <p>{p.description}</p>
              <div className="ia-line">
                <button aria-label={'Inspect ' + moduleKey(p)} onClick={() => select(p)}>
                  Details
                </button>
                {adding ? (
                  <button
                    aria-label={'Select ' + moduleKey(p)}
                    aria-pressed={active}
                    className={active ? 'selected' : ''}
                    onClick={() =>
                      pick(active ? basket.filter((x) => x.digest !== p.digest) : [...basket, p])
                    }
                  >
                    {active ? <Check /> : <Plus />}
                    {active ? 'Selected' : 'Select'}
                  </button>
                ) : (
                  <button
                    className="primary"
                    aria-label={(edit ? 'Edit ' : 'Request ') + moduleKey(p)}
                    onClick={() => choose([p])}
                  >
                    {edit ? 'New version' : 'Request'}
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
}
export function CentralCatalog({ catalogs, call }: { catalogs: Library[]; call: Call }) {
  const [id, select] = useState('');
  const catalog = catalogs.length === 1 ? catalogs[0] : catalogs.find((c) => c.id === id);
  return (
    <section className="ia-card gp">
      <div className="gp-target">
        {catalogs.length > 1 ? (
          <label>
            Catalog
            <select value={catalog?.id ?? ''} onChange={(e) => select(e.target.value)}>
              <option value="">Choose a catalog…</option>
              {catalogs.map((c) => (
                <option key={c.id}>{c.id}</option>
              ))}
            </select>
          </label>
        ) : (
          <strong>Catalog · {catalog?.id}</strong>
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
  const target: Target = library
    ? { catalog: library.id }
    : { cluster: group!.cluster, namespace: group!.namespace };
  const [draft, set] = useState<Offering | Path>(),
    [base, from] = useState<Ref>(),
    [modules, cache] = useState<Record<string, Offering>>({}),
    [adding, select] = useState(false),
    [selection, open] = useState<{ pin: Ref; detail: Detail }>(),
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
        open({ pin: p, detail: first });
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
    cache({});
    fail('');
  }
  return (
    <div className="of-catalog">
      {(draft || selection) && !adding && (
        <button disabled={busy} onClick={reset}>
          <ChevronLeft /> Back to catalog
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p role="status">Checking pinned definitions…</p>
      ) : selection ? (
        <>
          <div className="ia-line">
            <h3>{selection.pin.id}</h3>
            <VersionBadges status={selection.detail.lifecycle} />
          </div>
          <OrderForm
            library={library}
            selected={selection.pin}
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
                <Boxes /> New offering
              </button>
              <button
                className="primary"
                onClick={() => set({ ...blank, kind: 'GoldenPath', shared: empty(), stacks: [] })}
              >
                <Layers3 /> New Golden Path
              </button>
            </div>
          )}
          <Picker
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
