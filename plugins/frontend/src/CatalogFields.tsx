import { useState } from 'react';
import { RE2JS } from 're2js';
import { CircleAlert, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage } from './language.js';
export type Value = string | number | boolean | Value[] | { [key: string]: Value };
export type Property = {
  type: 'string' | 'integer' | 'boolean' | 'array' | 'object';
  title?: string;
  description?: string;
  enum?: Value[];
  default?: Value;
  minimum?: number;
  maximum?: number;
  pattern?: string;
};
export type Schema = {
  type: 'object';
  additionalProperties: false;
  properties: Record<string, Property>;
  required: string[];
};
export const printable = (v: Value) => (typeof v === 'object' ? JSON.stringify(v) : String(v));

export function fits(p: Property, v: Value) {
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
export function Input({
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
  const { t } = useLanguage();
  const choices = prop.enum ?? (prop.type === 'boolean' ? [true, false] : undefined);
  const label = prop.title || name.split('.').at(-1)!.replaceAll('_', ' ');
  return (
    <label>
      {label}
      {required ? ' *' : ''}
      {invalid && (
        <small role="alert">
          {required && value === undefined
            ? t('A value is required.')
            : t('Check the allowed value and limits.')}
        </small>
      )}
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
            {prop.default !== undefined
              ? t('Default ·') + ' ' + printable(prop.default)
              : t('Choose…')}
          </option>
          {choices.map((v, i) => (
            <option key={i} value={i}>
              {printable(v)}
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
          placeholder={
            prop.default !== undefined ? t('Default ·') + ' ' + String(prop.default) : undefined
          }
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
          prop.minimum !== undefined ? t('Min') + ' ' + prop.minimum : '',
          prop.maximum !== undefined ? t('Max') + ' ' + prop.maximum : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </label>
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
  const { t } = useLanguage();
  const [text, set] = useState(JSON.stringify(values ?? []));
  const [invalid, mark] = useState(false);
  return (
    <label>
      {t('Allowed')} {kind} {t('values · JSON list')}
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
      {invalid && <span role="alert">{t('Enter 1–16 matching JSON choices before preview.')}</span>}
    </label>
  );
}
export function parseChoices(type: Property['type'], text: string): Value[] {
  return text.split(',').map((x) => {
    const v = x.trim();
    if (type === 'integer' && /^-?\d+$/.test(v)) return Number(v);
    if (type === 'boolean' && (v === 'true' || v === 'false')) return v === 'true';
    return v;
  });
}
export function validChoices(p: Property) {
  const list = p.enum;
  const collection = p.type === 'array' || p.type === 'object';
  return (
    (!list ||
      (list.length > 0 &&
        list.length <= (collection ? 16 : 32) &&
        new Set(list.map(printable)).size === list.length &&
        list.every((v) => fits(p, v)))) &&
    (p.default === undefined || fits(p, p.default))
  );
}
function AllowedValues({
  property: p,
  write,
}: {
  property: Property;
  write: (change: Partial<Property>) => void;
}) {
  const { t } = useLanguage();
  const [text, change] = useState(() => p.enum?.join(', ') ?? '');
  const [removed, notice] = useState(false);
  function update(next: string, limited: boolean) {
    change(next);
    const list = limited ? (next.trim() ? parseChoices(p.type, next) : []) : undefined;
    const lost = !!list && p.default !== undefined && !list.includes(p.default);
    if (lost) notice(true);
    write({ enum: list, ...(lost ? { default: undefined } : {}) });
  }
  return (
    <div className="of-list">
      <label>
        <input
          type="checkbox"
          checked={!!p.enum}
          onChange={(e) => update(text, e.target.checked)}
        />{' '}
        {t('Limit to a list of choices')}
      </label>
      {p.enum && (
        <>
          <label>
            {t('Allowed values · comma separated')}
            <input
              value={text}
              maxLength={4160}
              placeholder={
                p.type === 'integer'
                  ? '1, 2, 3'
                  : p.type === 'boolean'
                    ? 'true, false'
                    : 'T1, T2, T3, T4'
              }
              onChange={(e) => update(e.target.value, true)}
              aria-invalid={!validChoices(p)}
            />
          </label>
          <div className="ia-line of-chips">
            {p.enum
              .filter((v) => v !== '')
              .slice(0, 32)
              .map((v, i) => (
                <code key={i}>{printable(v)}</code>
              ))}
          </div>
          <small>{t('The requester selects one value. The module receives it unchanged.')}</small>
          {!validChoices(p) && (
            <small role="alert">
              {t('Enter 1–32 distinct values matching the field type and limits.')}
            </small>
          )}
        </>
      )}
      {removed && p.default === undefined && (
        <small role="status">
          {t('The previous default was removed. Choose another default if needed.')}
        </small>
      )}
    </div>
  );
}
export function SchemaEditor({
  schema,
  update,
  native = false,
}: {
  schema: Schema;
  update: (s: Schema) => void;
  native?: boolean;
}) {
  const { t } = useLanguage();
  const [newField, expandField] = useState('');
  const [draft, setDraft] = useState(''),
    [type, setType] = useState<Property['type']>('string');
  const names = Object.keys(schema.properties);
  return (
    <div className="of-schema">
      <div className="ia-line">
        <label>
          {t('Field key')}
          <input
            value={draft}
            maxLength={32}
            placeholder="tier"
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <label>
          {t('Field type')}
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
            expandField(draft);
            setDraft('');
          }}
        >
          <Plus />
          {t('Add field')}
        </button>
      </div>
      {!!names.length && (
        <div className="of-prop-row of-head">
          <span>{t('Name')}</span>
          <span>{t('Type')}</span>
          <span>{t('Requirement')}</span>
          <span>{t('Default value')}</span>
        </div>
      )}
      {Object.entries(schema.properties).map(([k, p]) => {
        const write = (change: Partial<Property>) =>
          update({ ...schema, properties: { ...schema.properties, [k]: { ...p, ...change } } });
        return (
          <details key={k} open={newField === k || undefined} className="of-section of-prop">
            <summary>
              <span className="of-prop-row">
                <strong>{k}</strong>
                <code>{p.type}</code>
                <span>{schema.required.includes(k) ? t('Required') : t('Optional')}</span>
                <span>{p.default !== undefined ? printable(p.default) : '—'}</span>
                {!validChoices(p) ? <CircleAlert className="of-invalid" /> : <Pencil />}
              </span>
            </summary>
            <div className="gp-fields">
              <label>
                {t('Title')}
                <input
                  value={p.title ?? ''}
                  onChange={(e) => write({ title: e.target.value || undefined })}
                />
              </label>
              <label>
                {t('Description')}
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
                {t('Required')}
              </label>
              {p.type === 'string' ? (
                <label>
                  {t('Pattern')}
                  <input
                    maxLength={96}
                    value={p.pattern ?? ''}
                    onChange={(e) => write({ pattern: e.target.value || undefined })}
                  />
                </label>
              ) : p.type === 'integer' ? (
                (['minimum', 'maximum'] as const).map((n) => (
                  <label key={n}>
                    {t(n)}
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
                    {t('Use a dependency output without predefined choices')}
                  </label>
                  {p.enum && (
                    <Choices kind={p.type} values={p.enum} write={(v) => write({ enum: v })} />
                  )}
                </>
              ) : (
                <>
                  <AllowedValues property={p} write={write} />
                  <Input
                    name={k + ' ' + t('default')}
                    prop={{
                      ...p,
                      title: t('Default value'),
                      description: undefined,
                      default: undefined,
                    }}
                    invalid={p.default !== undefined && !fits(p, p.default)}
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
              <Trash2 /> {t('Remove field')}
            </button>
          </details>
        );
      })}
    </div>
  );
}
