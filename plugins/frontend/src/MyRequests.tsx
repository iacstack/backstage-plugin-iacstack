import { OperationalStatus, type Operational } from './OperationalStatus.js';
import { useState, useCallback, useId } from 'react';
import { useLanguage } from './language.js';
import { Drift, Guidance, RefreshStatus, StatusBadge, stale, useProgress } from './Progress.js';
import { HostLink, useNavigation, pageTarget } from './navigation.js';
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
  composition?: {
    phase: string;
    complete: boolean;
    partial?: boolean;
    reason?: string;
    historyReason?: 'attemptsDenied' | 'attemptsDisabled';
    templateCommit?: string;
    specDigest: string;
    children: {
      id: string;
      name: string;
      phase: string;
      operational?: Operational;
      observedAt?: string;
      impacts?: {
        source: string;
        assessment: string;
        checkState?: string;
        stale?: boolean;
        partial?: boolean;
        changedKeys?: string[];
      }[];
      attempts?: {
        availability: string;
        partial?: boolean;
        items: {
          handle: string;
          ordinal: number;
          outcome?: string;
          closure?: string;
          reason?: string;
          recordedAt: string;
          expiresAt: string;
        }[];
      };
    }[];
  };
  customerFlow?: boolean;
  reviewApproval?: 'approved' | 'rejected';
  proposal?: { kind: 'PR' | 'MR'; source: 'recipe' | 'flow'; at: string; url?: string };
  git?: string;
  gitObservedAt?: string;
  reason?: string;
  task?: string;
  url?: string;
  mergedAt?: string;
  commit?: string;
  createdAt?: string;
  observedAt?: string;
  items: {
    name: string;
    status: string;
    sync?: string;
    correlated?: boolean;
    syncAt?: string;
    handle?: string;
    reason?: string;
    drift?: string;
    observedAt?: string;
    dependencies?: string[];
    state: string;
    attempt?: number;
    approval?: string;
    operational?: Operational;
    policy?: string;
    since?: string;
    outputs?: unknown;
  }[];
};
type Event = { name?: string; at: string; status: string; seq: number };
const labels: Record<string, string> = {
  prCreated: 'PR created',
  mrCreated: 'MR created',
  flowCompleted: 'Task completed',
  flowFailed: 'Task failed',
  registered: 'Registered',
  queued: 'Queued',
  received: 'Received',
  uncertain: 'Delivery unconfirmed',
  partial: 'Partial delivery',
  accepted: 'Intent accepted',
  awaitingReadback: 'Awaiting readback',
  unsent: 'Not sent',
  refused: 'Refused',
  proposed: 'PR or MR created',
  git: 'Git review',
  kubernetesIntent: 'Kubernetes intent',
  unknown: 'Status unknown or stale',
  approval: 'Awaiting plan approval',
  open: 'In review',
  closed: 'Closed',
  merged: 'Merged',
};
function terminal(result: View) {
  const d = result.detail;
  if (!d) return false;
  if (
    d.status === 'refused' ||
    d.git === 'closed' ||
    (d.reason === 'taskFailed' && ['registered', 'queued'].includes(d.status))
  )
    return true;
  if (
    (d.reason && !d.items.every((n) => n.correlated)) ||
    (d.mode === 'git' &&
      !d.items.every((n) => n.correlated) &&
      (d.git !== 'merged' || stale(d.gitObservedAt ?? d.observedAt)))
  )
    return false;
  return (
    d.items.length > 0 &&
    d.items.every(
      (n) =>
        !n.reason &&
        (!n.operational || n.operational.evidence === 'Current') &&
        !stale(n.observedAt ?? d.observedAt) &&
        (d.mode === 'git' ? n.correlated || n.sync === 'Synced' : n.status === 'accepted') &&
        (['Verified', 'No changes', 'failed'].includes(n.state) || n.approval === 'Rejected'),
    )
  );
}
type View = { list?: Page; detail?: Detail; log?: Event[] };
function nextStep(n: Detail['items'][number], git: boolean) {
  if (n.reason) return n.reason;
  if (n.status === 'refused' || n.status === 'uncertain') return n.status;
  if (git && n.sync !== 'Synced') return 'awaitingSync';
  if (['Pending', 'Rejected', 'Expired'].includes(n.approval ?? '')) return;
  if (n.state === 'Waiting for dependency' || n.state === 'Dependency cycle') return 'blocked';
  return n.state === 'unknown'
    ? n.status === 'accepted' || n.sync === 'Synced'
      ? 'unavailable'
      : 'awaitingReceipt'
    : n.state;
}

type RequestProps = { call: Call; catalog?: () => void };
function useListState() {
  const [filters, change] = useState<Record<string, string>>({});
  const [cursor, page] = useState('');
  return { filters, change, cursor, page };
}
export function MyRequests(props: RequestProps) {
  const nav = useNavigation();
  const id = new URLSearchParams(nav.search).get('request') ?? '';
  const list = useListState();
  // A history change owns the selection. Keep list filters but reset the detail cursor.
  return <RequestView key={id} {...props} {...list} id={id} />;
}
function RequestView({
  call,
  catalog,
  id,
  filters,
  change,
  cursor,
  page,
}: RequestProps & ReturnType<typeof useListState> & { id: string }) {
  const { t, language } = useLanguage();
  const nav = useNavigation();
  const refreshDescription = useId();
  const [before, older] = useState('');
  const params = new URLSearchParams(Object.entries({ ...filters, cursor }).filter(([, v]) => !!v));
  const path = id ? (/^[0-9a-f-]{36}$/.test(id) ? 'requests/' + id : '') : 'requests?' + params;
  const read = useCallback(
    async (signal: AbortSignal, previous?: View, child?: string): Promise<View> => {
      if (!id) return { list: (await call(path, undefined, signal)) as Page };
      if (child && previous?.detail) {
        const part = (await call(
          path + '/progress?child=' + encodeURIComponent(child),
          undefined,
          signal,
        )) as Detail;
        if (part.id !== id || part.items.length !== 1 || part.items[0].handle !== child)
          throw Error();
        // Re-evaluate shared evidence too. A lost grant or changed Git status
        // must not leave sibling evidence from the previous context on screen.
        if (
          !part.reason &&
          !part.items[0].reason &&
          (!part.customerFlow || previous.detail.items.length === 1) &&
          part.git === previous.detail.git &&
          part.status === previous.detail.status
        ) {
          return {
            ...previous,
            detail: {
              ...part,
              observedAt:
                previous.detail.items.length === 1 ? part.observedAt : previous.detail.observedAt,
              items: previous.detail.items.map((n) => (n.handle === child ? part.items[0] : n)),
            },
          };
        }
        if (signal.aborted) throw Error();
      }
      const detail = (await call(path, undefined, signal)) as Detail;
      if (detail.id !== id || !Array.isArray(detail.items)) throw Error();
      if (signal.aborted) throw Error();
      const log =
        before && previous?.log
          ? previous.log
          : ((await call(
              path + '/timeline' + (before ? '?before=' + before : ''),
              undefined,
              signal,
            )) as Event[]);
      return { detail, log };
    },
    [call, path, id, before],
  );
  const progress = useProgress(path ? path + '#' + before : '', read, terminal);
  const d = progress.data?.detail,
    list = progress.data?.list,
    log = progress.data?.log;
  const error = progress.error || (!path ? 'Record or evidence unavailable.' : '');
  function open(request: string) {
    nav.navigate(pageTarget(nav, { request }));
  }
  const date = (s: string) => new Date(s).toLocaleString(language);
  const text = (s: string) => t(labels[s] ?? s);
  const badge = (s: string) => <StatusBadge value={s} label={labels[s] ?? s} />;
  const title = (r: Item) => (
    <>
      <strong>
        #{r.id.slice(0, 8)} · {r.item} · {r.version}
      </strong>{' '}
      · {r.owner} · {r.destination} · {text(r.mode)} · {date(r.created)} · {badge(r.status)}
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
  const gitOld = stale(d?.gitObservedAt ?? d?.observedAt);
  if (id)
    return (
      <section className="ia-card ia-requests">
        <button onClick={() => open('')}>{t('My Requests')}</button>
        {path && (
          <RefreshStatus
            {...progress}
            label={d && d.items.length > 1 ? 'Refresh all' : 'Refresh'}
          />
        )}
        {error ? (
          <p role="alert">{t(error)}</p>
        ) : !d ? (
          <p role="status">{t('Loading…')}</p>
        ) : (
          <>
            <h3>{title(d)}</h3>
            <code>{d.id}</code>
            <div role="status">
              {d.status === 'accepted' && d.composition && !d.composition.complete && (
                <p>{t('The parent was accepted. Execution remains unverified.')}</p>
              )}
              {d.status === 'partial' && <Guidance reason="partial" />}
              {d.proposal && (
                <div className="ia-proposal-receipt">
                  <strong>{t(d.proposal.kind === 'MR' ? 'MR created' : 'PR created')}</strong>
                  {d.proposal.url && /^https:\/\//.test(d.proposal.url) && (
                    <>
                      {' '}
                      ·{' '}
                      <a href={d.proposal.url} target="_blank" rel="noreferrer">
                        {t(d.proposal.kind === 'MR' ? 'View MR' : 'View PR')}
                      </a>
                    </>
                  )}
                  <small>
                    {' '}
                    ·{' '}
                    {t(
                      d.proposal.source === 'flow'
                        ? 'Reported by the authorized workflow'
                        : 'Verified by the repository integration',
                    )}{' '}
                    · {date(d.proposal.at)}
                  </small>
                  {!d.items.some((n) => n.correlated || n.sync === 'Synced') &&
                    d.git !== 'merged' &&
                    d.git !== 'closed' && (
                      <p>{t('After the merge, track resource creation in My Requests.')}</p>
                    )}
                </div>
              )}
              {d.customerFlow && d.status === 'flowCompleted' && (
                <p>
                  {t(
                    'Task completed without confirmation of PR or MR creation. Ask the platform team to check the original task. Do not resubmit.',
                  )}
                </p>
              )}
              {d.customerFlow && d.status === 'refused' && (
                <p>
                  {t(
                    'Submission stopped before dispatch. Check the configuration and preview again.',
                  )}
                </p>
              )}
              {!(
                d.customerFlow &&
                (d.proposal ||
                  d.status === 'refused' ||
                  (d.status === 'flowCompleted' && !d.reason))
              ) && (
                <Guidance
                  reason={
                    d.reason ??
                    (d.git === 'open' || d.git === 'closed'
                      ? d.git
                      : d.status === 'partial'
                        ? undefined
                        : d.status)
                  }
                />
              )}
              {(!d.customerFlow || d.items.some((n) => n.observedAt)) &&
                stale(d.observedAt) &&
                badge('Stale')}
              {!d.composition && d.items.length > 0 && (
                <p>
                  {t('Verified resources')} ·{' '}
                  {
                    d.items.filter(
                      (n) =>
                        !n.reason &&
                        !(d.mode === 'git' && !n.correlated && gitOld) &&
                        !stale(n.observedAt ?? d.observedAt) &&
                        n.state === 'Verified' &&
                        (d.mode === 'git'
                          ? n.correlated || (n.sync === 'Synced' && d.git === 'merged')
                          : n.status === 'accepted'),
                    ).length
                  }
                  /{d.items.length}
                </p>
              )}
            </div>
            {d.observedAt && (
              <p>
                {t('Last observation')} · {date(d.observedAt)}
              </p>
            )}
            <ol className="ia-timeline">
              <li>
                {t('Registration')} · {date(d.created)}
              </li>
              <li>
                Scaffolder ·{' '}
                {d.task && /^[a-zA-Z0-9_-]{1,128}$/.test(d.task) ? (
                  <HostLink to={{ task: d.task }}>
                    {t('Track task')} · {d.task}
                  </HostLink>
                ) : d.customerFlow && (d.proposal || d.status === 'flowCompleted') ? (
                  t('Task completed')
                ) : d.customerFlow && d.status === 'flowFailed' ? (
                  t('Task failed')
                ) : (
                  t('Task not confirmed')
                )}
              </li>
              {d.reviewApproval && !gitOld && (
                <li>
                  {t(
                    d.reviewApproval === 'approved' ? 'Git review approved' : 'Git review rejected',
                  )}{' '}
                  · {t('This decision does not approve the infrastructure plan.')}
                </li>
              )}
              {d.mode === 'git' && ((!d.customerFlow && !d.proposal) || d.git) && (
                <>
                  <li>
                    {t('Git review')} · {badge(gitOld ? 'Stale' : (d.git ?? 'unknown'))}{' '}
                    {d.createdAt && date(d.createdAt)}
                    {d.gitObservedAt && (
                      <small>
                        {t('Observed at')} · {date(d.gitObservedAt)}
                      </small>
                    )}
                    {!d.proposal && !gitOld && d.url && /^https:\/\//.test(d.url) && (
                      <>
                        {' '}
                        ·{' '}
                        <a href={d.url} target="_blank" rel="noreferrer">
                          {t('Review proposal')}
                        </a>
                      </>
                    )}
                  </li>
                  {d.git === 'merged' && (
                    <li>
                      {t('Merged')} {d.mergedAt && date(d.mergedAt)}{' '}
                      {d.commit && <code>{d.commit}</code>}
                    </li>
                  )}
                </>
              )}
            </ol>
            {progress.busy && <small id={refreshDescription}>{t('Refreshing…')}</small>}
            {d.composition && (
              <section className="ia-card ia-requests">
                <h4>IaCStackComposition · {d.items[0]?.name}</h4>
                <p>
                  {badge(
                    d.composition.complete && stale(d.observedAt) ? 'Stale' : d.composition.phase,
                  )}{' '}
                  {!d.composition.templateCommit && d.composition.reason && t(d.composition.reason)}{' '}
                  {d.composition.partial && t('Partial')}
                </p>
                {d.composition.templateCommit && d.composition.reason !== d.reason && (
                  <Guidance reason={d.composition.reason} />
                )}
                <Guidance reason={d.composition.historyReason} />
                <p>
                  SHA-256 · <code>{d.composition.specDigest}</code>
                </p>
                {d.composition.templateCommit && (
                  <p>
                    {t('Template commit')} · <code>{d.composition.templateCommit}</code>
                  </p>
                )}
                {d.composition.children.map((child) => (
                  <article key={child.id}>
                    <h4>
                      {child.id} · {child.name}{' '}
                      {badge(stale(child.observedAt) ? 'Stale' : child.phase)}
                    </h4>
                    {child.observedAt && (
                      <small>
                        {t('Observed at')} · {date(child.observedAt)}
                      </small>
                    )}
                    {child.operational && (
                      <OperationalStatus data={child.operational} old={stale(child.observedAt)} />
                    )}{' '}
                    {child.impacts?.map((i) => (
                      <p key={i.source}>
                        {t('Output impact')} · {i.source} · {t(i.assessment)}{' '}
                        {i.stale && t('Stale')} {i.partial && t('Partial')}{' '}
                        {i.checkState && t(i.checkState)} {i.changedKeys?.join(', ')}
                      </p>
                    ))}
                    {child.attempts && child.attempts.availability !== 'Available' && (
                      <Guidance
                        reason={
                          child.attempts.availability === 'Expired'
                            ? 'attemptsExpired'
                            : 'attemptsUnavailable'
                        }
                      />
                    )}
                    {child.attempts?.availability === 'Available' && (
                      <details>
                        <summary>
                          {t('Retained attempts')} · {t(child.attempts.availability)}{' '}
                          {child.attempts.partial && t('Partial')}
                        </summary>
                        <ol>
                          {child.attempts.items.map((r) => (
                            <li key={r.handle}>
                              {t('Attempt')} {r.ordinal} · {date(r.recordedAt)} ·{' '}
                              {t(r.outcome ?? 'Unknown')} · {t(r.closure ?? 'Unknown')}{' '}
                              {r.reason && t(r.reason)} · {t('Expires')} {date(r.expiresAt)}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </article>
                ))}
              </section>
            )}
            {!d.composition &&
              d.items.map((n) => {
                const old =
                  (!d.customerFlow || !!n.observedAt) &&
                  (stale(n.observedAt ?? d.observedAt) ||
                    (d.mode === 'git' && !n.correlated && gitOld));
                const git = d.mode === 'git';
                return (
                  <article className="ia-card ia-requests" key={n.name}>
                    <div className="ia-line">
                      <h4>{n.name}</h4>
                      {n.handle && (
                        <button
                          type="button"
                          disabled={progress.busy}
                          aria-describedby={progress.busy ? refreshDescription : undefined}
                          onClick={() => progress.refresh(n.handle)}
                        >
                          {t('Refresh')} · {n.name}
                        </button>
                      )}
                    </div>
                    {!!n.dependencies?.length && (
                      <p>
                        {t('Depends on')} · {n.dependencies.join(', ')}
                      </p>
                    )}
                    {n.observedAt && (
                      <small>
                        {t('Observed at')} · {date(n.observedAt)}
                      </small>
                    )}
                    {!git && (
                      <p>
                        {t('Delivery')} · {badge(n.status)}
                      </p>
                    )}
                    {(d.customerFlow || d.proposal) && !n.correlated && !n.sync && !n.observedAt ? (
                      <>
                        <p>{t('No cluster confirmation yet.')}</p>
                        {n.reason && <Guidance reason={n.reason} />}
                      </>
                    ) : old ? (
                      <>
                        {badge('Stale')}
                        <Guidance reason={n.reason ?? d.reason ?? 'unavailable'} />
                      </>
                    ) : (
                      <>
                        {n.operational && <OperationalStatus data={n.operational} />}
                        <ol className="ia-timeline">
                          {git && ((!n.correlated && !d.customerFlow) || n.sync) && (
                            <li>
                              {t('Synchronization')} · {badge(n.sync ?? 'Unknown')}{' '}
                              {n.syncAt && date(n.syncAt)}
                            </li>
                          )}
                          {!n.operational && n.policy && (
                            <li>
                              {t('Policy')} · {text(n.policy)}
                            </li>
                          )}
                          {!n.operational && n.approval && (
                            <li>
                              {t('Plan decision')} · {badge(n.approval)}
                            </li>
                          )}
                          {!n.operational && (
                            <li>
                              Controller · {badge(n.state)}
                              {n.attempt !== undefined && (
                                <>
                                  {' '}
                                  · {t('Attempt')} {n.attempt}
                                </>
                              )}
                              {n.since && <> · {date(n.since)}</>}
                            </li>
                          )}
                          {n.drift && (
                            <li>
                              {t('Drift')} · <Drift value={n.drift} />
                            </li>
                          )}
                        </ol>
                        {!n.operational && n.approval === 'Pending' && (
                          <p>
                            {t(
                              d.customerFlow
                                ? 'An independent reviewer must check the exact plan with the Controller.'
                                : 'An independent reviewer must check this plan in Change Review.',
                            )}
                          </p>
                        )}
                        {n.approval === 'Expired' && (
                          <p>
                            {t(
                              'The plan expired. Ask the platform team to check the current execution. Do not resubmit.',
                            )}
                          </p>
                        )}
                        {n.approval === 'Rejected' && (
                          <p>
                            {t(
                              'Ask the platform team to review the rejection before submitting another request.',
                            )}
                          </p>
                        )}
                        {(!git || n.correlated || (!d.customerFlow && d.git === 'merged')) &&
                          (!d.reason || n.reason || d.status === 'partial') && (
                            <Guidance reason={nextStep(n, git && !n.correlated)} />
                          )}
                        {!!n.outputs && <pre>{JSON.stringify(n.outputs, null, 2)}</pre>}
                      </>
                    )}
                  </article>
                );
              })}
            <h3>{t('Delivery history')}</h3>
            <ol className="ia-timeline">
              {log?.map((e) => (
                <li key={e.seq}>
                  {date(e.at)} · {e.name} {text(e.status)}
                </li>
              ))}
            </ol>
            {log?.length === 50 && (
              <button onClick={() => older(String(log.at(-1)?.seq))}>{t('Next page')}</button>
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
            {(list?.groups ?? [filters.group].filter(Boolean)).map((g) => (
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
          status: [
            'registered',
            'queued',
            'received',
            'proposed',
            'prCreated',
            'mrCreated',
            'flowCompleted',
            'flowFailed',
            'accepted',
            'partial',
            'refused',
            'uncertain',
          ],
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
      <RefreshStatus {...progress} />
      {error ? (
        <p role="alert">{t(error)}</p>
      ) : !list ? (
        <p role="status">{t('Loading…')}</p>
      ) : (
        <>
          <p role="status">{list.total || t('No requests observed.')}</p>
          {!list.total && catalog && (
            <button onClick={catalog}>{t('Infrastructure Catalog')}</button>
          )}
          {list.items.map((r) => (
            <p key={r.id}>
              <button onClick={() => open(r.id)}>{title(r)}</button>
            </p>
          ))}
          {list.cursor && <button onClick={() => page(list!.cursor!)}>{t('Next page')}</button>}
        </>
      )}
    </section>
  );
}
