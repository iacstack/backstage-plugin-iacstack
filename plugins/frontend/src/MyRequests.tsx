import { useState, useEffect } from 'react';
import { useLanguage } from './language.js';
import { useRead } from './Portal.js';
import type { Call } from './model.js';
type Item = {
  changed?: string;
  children?: { name: string; status: string }[];
  id: string;
  item: string;
  version: string;
  destination: string;
  owner: string;
  mode: string;
  created: string;
  status: string;
};
type Page = { items: Item[]; groups: string[]; total: number; cursor?: string };
type Detail = Item & {
  git?: string;
  createdAt?: string;
  observedAt: string;
  items: {
    name: string;
    status: string;
    sync?: string;
    dependencies?: string[];
    state: string;
    attempt?: number;
    approval?: string;
    policy?: string;
    since?: string;
    outputs?: unknown;
  }[];
};
type Event = { name?: string; at: string; status: string; seq: number };
const labels: Record<string, string> = {
  received: 'Received',
  uncertain: 'Delivery unconfirmed',
  partial: 'Partial delivery',
  accepted: 'Intent accepted',
  unsent: 'Not sent',
  refused: 'Refused',
  proposed: 'PR created',
  git: 'Git review',
  kubernetesIntent: 'Kubernetes intent',
  unknown: 'Status unknown or stale',
  approval: 'Awaiting plan approval',
  open: 'In review',
  closed: 'Closed',
  merged: 'Merged',
};
export function MyRequests({ call, tick }: { call: Call; tick: number }) {
  const { t, language } = useLanguage();
  const [id, select] = useState(
    () => new URLSearchParams(window.location.search).get('request') ?? '',
  );
  const [filters, change] = useState<Record<string, string>>({});
  const [cursor, page] = useState(''),
    [before, older] = useState('');
  const params = new URLSearchParams(Object.entries({ ...filters, cursor }).filter(([, v]) => !!v));
  const list = useRead<Page>(call, !id ? 'requests?' + params : '', tick);
  const path = id && /^[0-9a-f-]{36}$/.test(id) ? 'requests/' + id : '';
  const detail = useRead<Detail>(call, path, tick);
  const log = useRead<Event[]>(
    call,
    path ? path + '/timeline' + (before ? '?before=' + before : '') : '',
    tick,
  );
  const [, clock] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => clock((n) => n + 1), 15000);
    return () => clearInterval(timer);
  }, []);
  function open(key: string) {
    select(key);
    older('');
    const url = new URL(window.location.href);
    url.searchParams.set('area', 'myRequests');
    url.searchParams.delete('proposal');
    if (key) url.searchParams.set('request', key);
    else url.searchParams.delete('request');
    window.history.replaceState(window.history.state, '', url);
  }
  const date = (s: string) => new Date(s).toLocaleString(language);
  const text = (s: string) => t(labels[s] ?? s);
  const title = (r: Item) => (
    <>
      <strong>
        #{r.id.slice(0, 8)} · {r.item} · {r.version}
      </strong>{' '}
      · {r.owner} · {r.destination} · {text(r.mode)} · {date(r.created)} · {text(r.status)}
      {r.changed && (
        <>
          {' '}
          · {t('Receipt updated')} {date(r.changed)}
        </>
      )}
      {r.children?.map((child) => (
        <span key={child.name}>
          {' '}
          · {child.name} ({text(child.status)})
        </span>
      ))}
    </>
  );
  const d = detail.data;
  const stale = d && Date.now() - Date.parse(d.observedAt) > 300000;
  const error =
    list.error ||
    detail.error ||
    log.error ||
    (id && !path ? 'Record or evidence unavailable.' : '');
  if (id)
    return (
      <section className="ia-card ia-requests">
        <button onClick={() => open('')}>{t('My Requests')}</button>
        {error ? (
          <p role="alert">{t(error)}</p>
        ) : !d ? (
          <p role="status">{t('Loading…')}</p>
        ) : (
          <>
            <h3>{title(d)}</h3>
            <p>
              {t('Last observation')} · {date(d.observedAt)}
            </p>
            {['uncertain', 'partial', 'refused', 'received'].includes(d.status) && (
              <p role="alert">
                {t(
                  'Check with the platform team before resubmitting. Confirmed resources are retained.',
                )}
              </p>
            )}
            {stale ? (
              <p role="alert">{t('Status unknown or stale')}</p>
            ) : (
              <>
                {d.mode === 'git' && (
                  <p>
                    Git · {text(d.git ?? 'unknown')} {d.createdAt && date(d.createdAt)}
                  </p>
                )}
                <p>
                  {t('Observed resources')} · {d.items.filter((n) => n.state !== 'unknown').length}/
                  {d.items.length}
                </p>
                {d.items.map((n) => (
                  <article className="ia-card ia-requests" key={n.name}>
                    <h4>{n.name}</h4>
                    {!!n.dependencies?.length && (
                      <p>
                        {t('Depends on')} · {n.dependencies.join(', ')}
                      </p>
                    )}
                    <p>
                      {d.mode === 'git'
                        ? t('Synchronization') + ' · ' + text(n.sync ?? 'unknown')
                        : text(n.status)}
                    </p>
                    <p>
                      Controller · {text(n.state)}{' '}
                      {n.attempt && (
                        <>
                          {' '}
                          · {t('Attempt')} {n.attempt}
                        </>
                      )}{' '}
                      {n.since && date(n.since)}
                    </p>
                    {n.approval === 'Pending' && (
                      <p>{t('An independent reviewer must check this plan in Change Review.')}</p>
                    )}
                    {n.policy && (
                      <p>
                        {t('Policy')} · {text(n.policy)}
                      </p>
                    )}
                    {n.approval && (
                      <p>
                        {t('Plan decision')} · {text(n.approval)}
                      </p>
                    )}
                    {!!n.outputs && <pre>{JSON.stringify(n.outputs, null, 2)}</pre>}
                  </article>
                ))}
              </>
            )}
            <h3>{t('Delivery history')}</h3>
            <ol>
              {log.data?.map((e) => (
                <li key={e.seq}>
                  {date(e.at)} · {e.name} {text(e.status)}
                </li>
              ))}
            </ol>
            {log.data?.length === 50 && (
              <button onClick={() => older(String(log.data?.at(-1)?.seq))}>{t('Next page')}</button>
            )}
            {before && <button onClick={() => older('')}>{t('Latest events')}</button>}
          </>
        )}
      </section>
    );
  const field = (name: string) => ({
    value: filters[name] ?? '',
    onChange: (e: { target: { value: string } }) => {
      page('');
      change({ ...filters, [name]: e.target.value });
    },
  });
  return (
    <section className="ia-card ia-requests">
      <div className="ia-line">
        <label>
          {t('Owner')}
          <select {...field('group')}>
            <option value="">{t('My Requests')}</option>
            {(list.data?.groups ?? [filters.group].filter(Boolean)).map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        {Object.entries({ destination: 'Destination', item: 'Item' }).map(([k, v]) => (
          <label key={k}>
            {t(v)}
            <input {...field(k)} />
          </label>
        ))}
        {Object.entries({
          mode: ['git', 'kubernetesIntent'],
          status: ['received', 'proposed', 'accepted', 'partial', 'refused', 'uncertain'],
        }).map(([k, values]) => (
          <label key={k}>
            {t(k === 'mode' ? 'Delivery' : 'Status')}
            <select {...field(k)}>
              <option value="">{t('All')}</option>
              {values.map((v) => (
                <option key={v} value={v}>
                  {text(v)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {['since', 'until'].map((k) => (
          <label key={k}>
            {t(k === 'since' ? 'From' : 'Through')} UTC
            <input
              type="date"
              value={filters[k]?.slice(0, 10) ?? ''}
              onChange={(e) =>
                field(k).onChange({
                  target: {
                    value: e.target.value
                      ? e.target.value + (k === 'since' ? 'T00:00:00.000Z' : 'T23:59:59.999Z')
                      : '',
                  },
                })
              }
            />
          </label>
        ))}
        <button
          onClick={() => {
            page('');
            change({});
          }}
        >
          {t('Reset filters')}
        </button>
      </div>
      {error ? (
        <p role="alert">{t(error)}</p>
      ) : !list.data ? (
        <p role="status">{t('Loading…')}</p>
      ) : (
        <>
          <p role="status">{list.data.total || t('No requests observed.')}</p>
          {list.data.items.map((r) => (
            <p key={r.id}>
              <button onClick={() => open(r.id)}>{title(r)}</button>
            </p>
          ))}
          {list.data.cursor && (
            <button onClick={() => page(list.data!.cursor!)}>{t('Next page')}</button>
          )}
        </>
      )}
    </section>
  );
}
