import { useState } from 'react';
import { Input, type Property, type Value } from './CatalogFields.js';
import { Review } from './GoldenPaths.js';
import { useLanguage } from './language.js';
import type { Call } from './model.js';
import { useRead } from './Portal.js';

type Target = { cluster: string; namespace: string };
type Entry = {
  name: string;
  version: string;
  digest: string;
  title?: string;
  description?: string;
  childIDs: string[];
  parameters: Record<string, Property & { required?: boolean }>;
};
type Catalog = { entries: Entry[]; configRevision: string; delivery: string };

function Order({ call, target, entry }: { call: Call; target: Target; entry: Entry }) {
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [values, setValues] = useState<Record<string, Value | undefined>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const { name: template, version, digest } = entry;
  const parameters = { ...values };
  let valid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);
  const fields = Object.entries(entry.parameters).map(([key, prop]) => {
    const required = !!prop.required && prop.default === undefined;
    if (!prop.enum && ['object', 'array', 'number'].includes(prop.type)) {
      const raw = text[key] ?? '';
      try {
        if (raw) parameters[key] = JSON.parse(raw);
        else if (required) valid = false;
      } catch {
        valid = false;
      }
      return (
        <label key={key}>
          {prop.title ?? key} · JSON {required ? '*' : ''}
          <textarea
            maxLength={32768}
            value={raw}
            onChange={(e) => setText({ ...text, [key]: e.target.value })}
          />
        </label>
      );
    }
    if (required && values[key] === undefined) valid = false;
    return (
      <Input
        key={key}
        name={key}
        prop={prop}
        required={required}
        value={values[key]}
        write={(v) => setValues({ ...values, [key]: v })}
      />
    );
  });
  return (
    <Review
      call={call}
      enabled={valid}
      payload={{
        mode: 'consume',
        model: 'composition',
        ...target,
        name,
        templateRef: { name: template, version, digest },
        parameters,
      }}
      guided={{
        controls: (
          <>
            <label>
              {t('Composition name')}
              <input value={name} maxLength={63} onChange={(e) => setName(e.target.value)} />
            </label>
            {fields}
          </>
        ),
        outline: () => (
          <aside className="of-section">
            <h3>
              {entry.title ?? template} · {version}
            </h3>
            <p>{entry.description}</p>
            <p>
              {t('Controller creates the child resources.')} {entry.childIDs.join(', ')}
            </p>
            <code>{digest}</code>
          </aside>
        ),
        target: (
          <p>
            {target.cluster} / {target.namespace} · {template} {version}
          </p>
        ),
      }}
    />
  );
}
export function PlatformCatalog({ call, target }: { call: Call; target: Target }) {
  const { t } = useLanguage();
  const [tick, refresh] = useState(0),
    [selection, select] = useState('');
  const { data, error } = useRead<Catalog>(
    call,
    'platform/' + target.cluster + '/' + target.namespace,
    tick,
  );
  const entry = data?.entries.find((e) => e.digest === selection);
  return (
    <section className="ia-card">
      <h3>
        {t('Controller catalog · lab only')} · {target.cluster} / {target.namespace}
      </h3>
      <button
        type="button"
        onClick={() => {
          select('');
          refresh(tick + 1);
        }}
      >
        {t('Refresh catalog')}
      </button>
      {error ? (
        <p role="alert">{t('Record or evidence unavailable.')}</p>
      ) : !data ? (
        <p role="status">{t('Reading catalog…')}</p>
      ) : (
        <>
          <p>
            {data.configRevision} ·{' '}
            {t(data.delivery === 'git' ? 'Git review' : 'Kubernetes intent')}
          </p>
          <label>
            {t('Version')}
            <select value={selection} onChange={(e) => select(e.target.value)}>
              <option value="">{t('Choose…')}</option>
              {data.entries.map((e) => (
                <option key={e.digest} value={e.digest}>
                  {e.name} · {e.version}
                </option>
              ))}
            </select>
          </label>
          {entry && <Order key={selection} entry={entry} call={call} target={target} />}
        </>
      )}
    </section>
  );
}
