import { PlatformCatalog } from './PlatformCatalog.js';
import { Drift } from './Progress.js';
import { MyRequests } from './MyRequests.js';
import { ProposalStatus } from './ProposalStatus.js';
import type { Presentation } from './language.js';
import { LanguagePicker, LanguageProvider, useLanguage } from './language.js';
import { useState, useEffect, useRef } from 'react';
import {
  ClipboardList,
  Layers3,
  RefreshCw,
  Search,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Boxes,
  CircleCheck,
  Activity,
  ShieldCheck,
  OctagonAlert,
  GitCompare,
  PauseCircle,
  Clock3,
  Server,
  Plus,
  Network,
  Database,
  Terminal,
  GitPullRequest,
} from 'lucide-react';
import {
  Area,
  areaNames,
  Call,
  Row,
  Fleet,
  driftLabel,
  key,
  time,
  topology,
  diagnosis,
  health,
  scopeView,
  downstream,
} from './model.js';
import { Operations } from './Operations.js';
import { CentralCatalog } from './OfferingCatalog.js';
import { GoldenPaths } from './GoldenPaths.js';

export function useRead<T>(call: Call, path: string, tick: number) {
  const [value, set] = useState<{ path: string; data?: T; error?: string }>({ path: '' });
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    // Discard closed evidence before another read can reuse the same URL.
    if (!path) set({ path: '' });
    if (path)
      call(path, undefined, controller.signal).then(
        (data) => {
          if (live) set({ path, data: data as T });
        },
        (e) => {
          if (live) set({ path, error: e.message });
        },
      );
    return () => {
      live = false;
      controller.abort();
    };
  }, [call, path, tick]);
  return value.path === path ? value : { path };
}
export function Badge({ value }: { value?: string }) {
  const { t } = useLanguage();
  const v = value ?? 'Unknown';
  const tone = /^(ready|succeeded|verified|nochanges|runsucceeded|connected|delivered)$/i.test(v)
    ? 'good'
    : /^(failed|blocked|detected|deny|error|rejected|unavailable)$/i.test(v)
      ? 'bad'
      : /^(approval|pending|waiting|stale|partial|requireapproval|drift|driftdetected)$/i.test(v)
        ? 'warn'
        : /^(running|applying|accepted)$/i.test(v)
          ? 'live'
          : '';
  return <span className={'ia-badge ' + tone}>{t(v)}</span>;
}
const metrics = [
  ['All stacks', Boxes, () => true],
  ['Ready', CircleCheck, (r: Row) => r.state === 'ready' && r.current !== false],
  ['Running', Activity, (r: Row) => r.state === 'running'],
  ['Waiting', Clock3, (r: Row) => ['waiting', 'pending'].includes(r.state)],
  ['Approval', ShieldCheck, (r: Row) => r.state === 'approval'],
  ['Blocked', OctagonAlert, (r: Row) => r.state === 'blocked'],
  ['Failed', OctagonAlert, (r: Row) => r.state === 'failed'],
  ['Drift', GitCompare, (r: Row) => r.drift === 'Detected'],
  ['Idle', PauseCircle, (r: Row) => r.state === 'idle'],
  ['Suspended', PauseCircle, (r: Row) => r.state === 'suspended'],
] as const;
export function Pager({
  page,
  total,
  change,
}: {
  page: number;
  total: number;
  change: (p: number) => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="ia-line ia-pager">
      <span>
        {total ? 1 + page * 10 : 0}–{Math.min(total, 10 + page * 10)} {t('of')} {total}
      </span>
      <button
        aria-label={t('Previous page')}
        disabled={page === 0}
        onClick={() => change(page - 1)}
      >
        <ChevronLeft />
      </button>
      <button
        aria-label={t('Next page')}
        disabled={page * 10 + 10 >= total}
        onClick={() => change(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}
function Topology({ rows, row, select }: { rows: Row[]; row: Row; select: (r: Row) => void }) {
  const { t } = useLanguage();
  const { layers, cycle } = topology(rows, row);
  if (!row.dependencies) return <p>{t('Topology unavailable for this identity.')}</p>;
  const nodes = layers.flatMap((layer, i) =>
    layer.map((r, j) => ({
      r,
      x: 24 + i * 265,
      y: 26 + (j + (Math.max(...layers.map((l) => l.length)) - layer.length) / 2) * 154,
    })),
  );
  const h = Math.max(...nodes.map((n) => n.y)) + 148,
    w = layers.length * 265;
  return (
    <div className="ia-card">
      <h3>{t('Dependency map')}</h3>
      <p>
        {t('Prerequisite → dependent ·')} {row.cluster} / {row.namespace}
        {t('. Edges show declared dependencies only.')}
      </p>
      {cycle && <p role="alert">{t('Cycle or unresolved order. Check the dependency list.')}</p>}
      <div className="ia-scroll">
        <div className="ia-graph" style={{ width: w, height: h }}>
          <svg width={w} height={h} aria-hidden="true">
            <defs>
              <marker
                id="ia-arrow"
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L6,3 L0,6" fill="#487bd9" />
              </marker>
            </defs>
            {nodes.flatMap(({ x, y, r }) =>
              r.dependencies?.map((d) => {
                const p = nodes.find((n) => n.r.name === d);
                if (!p || p.x >= x) return null;
                return (
                  <path
                    key={d + r.name}
                    d={
                      'M' +
                      (p.x + 201) +
                      ',' +
                      (p.y + 58) +
                      ' C' +
                      (p.x + 236) +
                      ',' +
                      (p.y + 58) +
                      ' ' +
                      (x - 38) +
                      ',' +
                      (y + 58) +
                      ' ' +
                      (x - 4) +
                      ',' +
                      (y + 58)
                    }
                    stroke="#487bd9"
                    strokeWidth="2"
                    fill="none"
                    markerEnd="url(#ia-arrow)"
                  />
                );
              }),
            )}
          </svg>
          {nodes.map(({ r, x, y }) => (
            <button
              key={r.uid}
              style={{ left: x, top: y }}
              className={r.uid === row.uid ? 'selected' : ''}
              onClick={() => select(r)}
            >
              <b>{r.name}</b>
              <small>
                {r.mode} · {r.namespace}
              </small>
              <Badge value={r.state} />
              <small>{diagnosis(r, t)}</small>
            </button>
          ))}
        </div>
      </div>
      <h4>{t('Dependency list')}</h4>
      {nodes.map(({ r }) => (
        <p key={r.uid}>
          <button onClick={() => select(r)}>{r.name}</button>{' '}
          {r.dependencies?.length
            ? t('Requires') + ' ' + r.dependencies.join(', ')
            : t('No visible prerequisites')}{' '}
          {r.unresolved ? ' ' + t('· Incomplete scope') : ''}
        </p>
      ))}
    </div>
  );
}
const filters = [
  'cluster',
  'namespace',
  'team',
  'environment',
  'service',
  'state',
  'drift',
  'approval',
  'requestId',
  'squad',
  'risk',
] as const;
const filterValue = (r: Row, field: (typeof filters)[number]) =>
  field === 'drift'
    ? driftLabel(r)
    : field === 'risk' || field === 'squad'
      ? (r[field] ?? 'Unknown')
      : r[field];
type PortalProps = {
  settings?: Presentation;
  explicit?: boolean;
  call: Call;
  entity?: string;
  area?: string;
  navigate?: (a: Area) => void;
};
export function Portal(props: PortalProps) {
  return (
    <LanguageProvider settings={props.settings}>
      <PortalContent {...props} />
    </LanguageProvider>
  );
}
function PortalContent(props: PortalProps) {
  const { t, language, theme } = useLanguage();
  const [local, go] = useState<Area>('operations');
  const area = props.area ?? local;
  if (!Object.prototype.hasOwnProperty.call(areaNames, area))
    return <p role="alert">{t('Unknown IaC Stack area.')}</p>;
  // A trusted template link needs only task authorization. Do not request fleet access.
  const ids =
    typeof window === 'undefined'
      ? []
      : new URLSearchParams(window.location.search).getAll('proposal');
  if (
    !props.entity &&
    !props.explicit &&
    area === 'operations' &&
    ids.length === 1 &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(ids[0])
  ) {
    return (
      <div className="ia-root" lang={language} data-appearance={theme}>
        <LanguagePicker />
        <h1>{t('Proposal status')}</h1>
        <ProposalStatus key={ids[0]} id={ids[0]} call={props.call} />
      </div>
    );
  }
  return (
    <Workspace
      key={area}
      call={props.call}
      entity={props.entity}
      explicit={props.explicit}
      area={area as Area}
      navigate={props.navigate ?? go}
    />
  );
}
function Workspace({
  explicit,
  call,
  entity,
  area,
  navigate,
}: {
  call: Call;
  entity?: string;
  explicit?: boolean;
  area: Area;
  navigate: (a: Area) => void;
}) {
  const { t, language, theme } = useLanguage();
  const tracking =
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('proposal');
  const builder = area === 'studio' || area === 'catalog',
    review = area === 'review';
  const [tick, setTick] = useState(0),
    [auto, automatic] = useState(true),
    [selected, choose] = useState(''),
    [tab, setTab] = useState('Overview');
  const [metric, focus] = useState(0),
    [search, find] = useState(''),
    [page, change] = useState(0),
    [values, filter] = useState<Record<string, string>>({}),
    [catalog, show] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (auto && area !== 'myRequests') {
      const id = setInterval(() => {
        if (!document.hidden) setTick((n) => n + 1);
      }, 20000);
      return () => clearInterval(id);
    }
  }, [auto, area]);
  const { data, error } = useRead<Fleet>(
    call,
    area === 'operations' && !explicit ? 'fleet' : 'fleet?area=' + area,
    tick,
  );
  const landing =
    !entity && !explicit && area === 'operations' && data?.area && data.area !== 'operations'
      ? data.area
      : undefined;
  useEffect(() => {
    if (landing) navigate(landing);
  }, [landing, navigate]);
  const [all, switchScope] = useState(review || builder);
  const { groups, mapped } = scopeView(data?.groups ?? [], entity, all);
  const permitted = data?.areas ?? ['operations'];
  const partial = groups.some((g) => g.status !== 'Connected');
  const rows = groups.flatMap((g) => g.rows ?? []);
  const availableFilters = filters.filter(
    (f) =>
      !['squad', 'risk', 'requestId'].includes(f) ||
      (review && (values[f] || rows.some((r) => !!r[f]))),
  );
  const visible = rows.filter(
    (r) =>
      [r.name, r.workflow, r.service].join(' ').toLowerCase().includes(search.toLowerCase()) &&
      availableFilters.every((f) => !values[f] || filterValue(r, f) === values[f]),
  );
  const subset = visible
    .filter(metrics[metric][2])
    .sort(
      (a, b) =>
        (review ? Date.parse(a.deadline ?? '') - Date.parse(b.deadline ?? '') : 0) ||
        Number(!!b.service) - Number(!!a.service) ||
        a.name.localeCompare(b.name) ||
        key(a).localeCompare(key(b)),
    );
  const p = Math.min(page, Math.max(0, Math.ceil(subset.length / 10) - 1));
  const row = rows.find((r) => key(r) === selected);
  const available = groups.some((g) => g.rows);
  const offers = [...new Set(groups.flatMap((g) => g.templates ?? []))];
  const destinations = groups.filter(
    (g) =>
      g.golden?.mode === (area === 'studio' ? 'design' : 'consume') && g.status === 'Connected',
  );
  const select = (r: Row) => {
    choose(key(r));
    setTab(review ? 'Governance' : 'Overview');
    root.current?.scrollIntoView();
  };
  const refresh = () => setTick((n) => n + 1);
  if (landing) return <p role="status">{t('Opening authorized area…')}</p>;
  if (error || (data && !permitted.includes(area)))
    return (
      <div className="ia-root" lang={language} data-appearance={theme}>
        <LanguagePicker />
        <p role="alert">{error ? t(error) : t('Area unavailable for this account.')}</p>
        {explicit && !entity && (
          <button
            onClick={() => {
              const home = new URL(window.location.href);
              home.searchParams.delete('area');
              window.location.assign(home.href);
            }}
          >
            {t('Return to IaC Stack')}
          </button>
        )}
      </div>
    );
  return (
    <div
      className={'ia-root' + (builder ? ' ia-builder' : '')}
      lang={language}
      data-appearance={theme}
      ref={root}
    >
      <header className="ia-top">
        <div className="ia-wordmark">
          <div className="ia-logo" aria-hidden="true" />
          IaC Stack
        </div>
        {data && !entity && (
          <nav className="ia-areas" aria-label={t('IaC Stack areas')}>
            {(Object.keys(areaNames) as Area[])
              .filter((k) => permitted.includes(k))
              .map((k) => {
                const Icon = {
                  operations: Activity,
                  studio: Layers3,
                  catalog: Boxes,
                  review: ShieldCheck,
                  myRequests: ClipboardList,
                }[k];
                return (
                  <button
                    key={k}
                    aria-current={area === k ? 'page' : undefined}
                    onClick={() => {
                      if (area !== k) navigate(k);
                    }}
                  >
                    <Icon />
                    {t(areaNames[k])}
                  </button>
                );
              })}
          </nav>
        )}
        <LanguagePicker />
      </header>
      {!entity && tracking && /^[a-zA-Z0-9_-]{1,128}$/.test(tracking) && (
        <section>
          <h2>{t('Proposal status')}</h2>
          <ProposalStatus id={tracking} key={tracking} call={call} />
        </section>
      )}
      <div className="ia-line ia-heading">
        <div>
          <h1>
            {row?.name ??
              (area === 'operations' ? t('Infrastructure Operations') : t(areaNames[area]))}
          </h1>
          {entity && <small>{entity}</small>}
        </div>
        {area !== 'myRequests' && (
          <div className="ia-line ia-tools">
            <label>
              <input type="checkbox" checked={auto} onChange={() => automatic(!auto)} />{' '}
              {t('Live · 20s')}
            </label>
            <button onClick={refresh}>
              <RefreshCw /> {t('Refresh')}
            </button>
            {area === 'catalog' && offers.length > 0 && (
              <button className="primary" onClick={() => show(!catalog)}>
                <Plus /> {t('Request infrastructure')}
              </button>
            )}
          </div>
        )}
      </div>
      {catalog && (
        <div className="ia-card">
          <h3>{t('Software Templates')}</h3>
          {offers.map((k) => (
            <p key={k}>
              <a href={'/create/templates/default/iacstack-' + k}>
                <GitPullRequest />{' '}
                {k === 'instance' ? t('Governed EC2') : t('Application environment')} <ArrowRight />
              </a>{' '}
              {t('· Platform · v1 ·')}{' '}
              {groups
                .filter((g) => g.templates?.includes(k))
                .map((g) => g.environment)
                .join(', ')}{' '}
              {t('· Requires Git review')}
            </p>
          ))}
        </div>
      )}
      {!data ? (
        <p role="status">{t('Reading configured clusters…')}</p>
      ) : area === 'myRequests' ? (
        <MyRequests
          call={call}
          catalog={permitted.includes('catalog') ? () => navigate('catalog') : undefined}
        />
      ) : builder ? (
        <>
          <p className="ia-intro">
            {area === 'studio'
              ? t(
                  'Design versioned offerings and Golden Paths. Register the reviewed Git revision before squads can use it.',
                )
              : t('Choose a complete solution or an individual offering.')}
          </p>
          {partial && (
            <p role="alert">
              {t('Some destinations are unavailable. Only connected scopes are selectable.')}
            </p>
          )}
          {data.platforms?.map((target) => (
            <PlatformCatalog
              key={target.cluster + '/' + target.namespace}
              target={target}
              call={call}
            />
          ))}
          {data.catalogs?.length ? (
            <CentralCatalog catalogs={data.catalogs} call={call} />
          ) : destinations.length ? (
            <GoldenPaths groups={destinations} call={call} close={() => navigate('operations')} />
          ) : data.platforms?.length ? null : (
            <p role="status">
              {offers.length
                ? t('Use Request infrastructure for your approved templates.')
                : t('No connected catalog destination.')}
            </p>
          )}
        </>
      ) : (
        <>
          <div className="ia-line ia-health">
            {health(groups).map(({ cluster, status, scopes }) => (
              <details key={cluster}>
                <summary>
                  <Server /> {cluster} <Badge value={status} />
                </summary>
                {scopes.map((g) => (
                  <div className="ia-line" key={g.namespace}>
                    {g.namespace} <Badge value={g.status} />
                  </div>
                ))}
              </details>
            ))}
            {!selected &&
              (mapped ? (
                <div className="ia-line" role="group" aria-label={t('Fleet scope')}>
                  {['My Squad', 'All authorized'].map((label, i) => (
                    <button
                      key={label}
                      aria-pressed={Boolean(i) === all}
                      className={Boolean(i) === all ? 'selected' : ''}
                      onClick={() => {
                        switchScope(Boolean(i));
                        filter({});
                        change(0);
                        focus(0);
                        find('');
                      }}
                    >
                      {t(label)}
                    </button>
                  ))}
                </div>
              ) : (
                <small>{t('All authorized · No matching squad')}</small>
              ))}
            <small>
              {t('Observed')} {time(data.observedAt, language)}
            </small>
          </div>
          {groups.some((g) => g.status !== 'Connected') && (
            <p role="alert">{t('Partial fleet. Counts include available records only.')}</p>
          )}
          {!available ? (
            <p>{t('No authorized observations in this scope.')}</p>
          ) : selected ? (
            <>
              <button onClick={() => choose('')}>
                <ArrowLeft /> {review ? t('Pending changes') : t('Fleet')}
              </button>
              {!row ? (
                <p>{t('Stack unavailable or replaced. Reopen the current record.')}</p>
              ) : (
                <>
                  <div className="ia-line ia-path">
                    <Badge value={row.state} />
                    {row.cluster} / {row.namespace} / {row.team} · {row.environment} · {row.mode}
                  </div>
                  <div className="ia-line ia-tabs">
                    {['Overview', 'Execution', 'History', 'Topology', 'Governance', 'Requests'].map(
                      (section) => (
                        <button
                          key={section}
                          className={section === tab ? 'selected' : ''}
                          onClick={() => setTab(section)}
                        >
                          {t(section)}
                        </button>
                      ),
                    )}
                  </div>
                  {tab === 'Topology' ? (
                    <Topology row={row} rows={rows} select={select} />
                  ) : (
                    <Operations
                      key={selected + tab}
                      call={call}
                      row={row}
                      tick={tick}
                      tab={tab}
                      refresh={refresh}
                    />
                  )}
                  {['Topology', 'Governance'].includes(tab) && row.dependencies && (
                    <Dependents row={row} rows={rows} partial={partial} select={select} />
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {review ? (
                <div className="ia-review-heading">
                  <ShieldCheck />
                  <div>
                    <h3>
                      {t('Pending approvals')}
                      {available && ' (' + visible.length + ')'}
                    </h3>
                    <small>
                      {t(
                        'Authorized targets, earliest deadline first. Open a change to verify the plan and required fields.',
                      )}
                    </small>
                  </div>
                </div>
              ) : (
                <div className="ia-metrics">
                  {metrics.map(([title, Icon, test], i) => (
                    <button
                      key={title}
                      className={metric === i ? 'selected' : ''}
                      onClick={() => {
                        focus(i);
                        change(0);
                      }}
                    >
                      <Icon />
                      <strong>{visible.filter(test).length}</strong>
                      {t(title)}
                    </button>
                  ))}
                </div>
              )}
              <section className="ia-table">
                <div className="ia-line ia-filter">
                  <label className="ia-search">
                    <Search />
                    <input
                      placeholder={t('Search stacks or workflows')}
                      aria-label={t('Search stacks')}
                      value={search}
                      onChange={(e) => {
                        find(e.target.value);
                        change(0);
                      }}
                    />
                  </label>
                  {availableFilters.map((f) => (
                    <select
                      key={f}
                      aria-label={t(f === 'requestId' ? 'Request ID' : f)}
                      value={values[f] ?? ''}
                      onChange={(e) => {
                        filter({ ...values, [f]: e.target.value });
                        change(0);
                      }}
                    >
                      <option value="">
                        {t(f === 'requestId' ? 'Request ID' : f[0].toUpperCase() + f.slice(1))}
                      </option>
                      {[...new Set(rows.map((r) => filterValue(r, f)))].filter(Boolean).map((v) => (
                        <option key={v} value={v}>
                          {['drift', 'state', 'approval', 'risk'].includes(f) || v === 'Unknown'
                            ? t(v ?? '')
                            : v}
                        </option>
                      ))}
                    </select>
                  ))}
                  <button
                    onClick={() => {
                      find('');
                      filter({});
                      focus(0);
                      change(0);
                    }}
                  >
                    {t('Reset')}
                  </button>
                </div>
                <div className="ia-scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          'Stack / workflow',
                          'Cluster / namespace',
                          'Squad / environment',
                          'Mode',
                          'State',
                          'Drift',
                          'Approval',
                          review ? 'Deadline' : 'Last check',
                          '',
                        ].map((heading) => (
                          <th key={heading}>{t(heading)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {subset.slice(p * 10, p * 10 + 10).map((r) => {
                        const Icon = r.name.endsWith('database')
                          ? Database
                          : r.name.endsWith('network')
                            ? Network
                            : r.mode === 'OnDemand'
                              ? Terminal
                              : Boxes;
                        return (
                          <tr key={key(r)}>
                            <td>
                              <button
                                disabled={!r.detail}
                                className="ia-link"
                                onClick={() => select(r)}
                              >
                                <Icon />
                                {r.name}
                              </button>
                              <small>{r.workflow ?? t('Default alias')}</small>
                              {review && r.requestId && (
                                <button
                                  type="button"
                                  className="ia-sibling"
                                  onClick={() => {
                                    filter({ requestId: r.requestId! });
                                    find('');
                                    change(0);
                                  }}
                                >
                                  {t('Request ID')} · {r.requestId}
                                </button>
                              )}
                              {review && (r.squad || r.risk) && (
                                <small>
                                  {[r.squad, r.risk && t(r.risk)].filter(Boolean).join(' · ')}
                                </small>
                              )}
                            </td>
                            <td>
                              {r.cluster}
                              <small>{r.namespace}</small>
                            </td>
                            <td>
                              {r.team}
                              <small>{r.environment}</small>
                            </td>
                            <td>{r.mode}</td>
                            <td>
                              <Badge value={r.state} />
                              <small>
                                {r.current === false ? t('Stale ·') + ' ' : ''}
                                {r.reason}
                              </small>
                            </td>
                            <td data-label={t('Drift')}>
                              <Drift value={driftLabel(r)} />
                            </td>
                            <td data-label={t('Approval')}>
                              {t(r.approval ?? '—')}
                              {r.state === 'approval' && (
                                <small>
                                  {r.policy} {t('· Due')} {time(r.deadline, language)}
                                </small>
                              )}
                            </td>
                            <td data-label={t(review ? 'Deadline' : 'Last check')}>
                              {time(review ? r.deadline : r.lastCheck, language)}
                            </td>
                            <td>
                              <button
                                disabled={!r.detail}
                                aria-label={t('Open') + ' ' + r.name}
                                onClick={() => select(r)}
                              >
                                <ChevronRight />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!subset.length && (
                  <p>
                    {review
                      ? t('No matching approvals in observed scopes.')
                      : t('No matching stacks.')}
                  </p>
                )}
                <Pager page={p} total={subset.length} change={change} />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
export function Dependents({
  row,
  rows,
  partial,
  select,
}: {
  row: Row;
  rows: Row[];
  partial: boolean;
  select: (r: Row) => void;
}) {
  const { t } = useLanguage();
  const view = downstream(rows, row, partial);
  return (
    <section className="ia-card">
      <h3>{t('Declared dependents')}</h3>
      <p>
        {t('Visible dependencies in this namespace. A block may involve another prerequisite.')}
      </p>
      {view.cycle && <p role="alert">{t('Cycle detected. Check the declared dependencies.')}</p>}
      {view.partial ? (
        <p role="status">{t('Incomplete scope. Only observed links are shown.')}</p>
      ) : !view.result.length ? (
        <p>{t('No declared dependents in this scope.')}</p>
      ) : null}
      {view.result.map(({ row: r, direct, blocked, known }) => (
        <div key={r.uid} className="ia-line ia-step">
          <button onClick={() => select(r)}>{r.name}</button>
          {direct ? t('Direct') : t('Transitive')} <Badge value={r.state} />
          {blocked
            ? t('Blocked by a prerequisite')
            : known
              ? t('No dependency block reported')
              : t('Status unknown or stale')}
        </div>
      ))}
    </section>
  );
}
