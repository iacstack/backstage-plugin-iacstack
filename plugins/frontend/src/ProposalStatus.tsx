import { useCallback } from 'react';
import { useLanguage } from './language.js';
import type { Call } from './model.js';
import { Drift, Guidance, RefreshStatus, StatusBadge, stale, useProgress } from './Progress.js';

type Result = {
  state: 'submitted' | 'unknown' | 'unavailable' | 'closed' | 'merged' | 'open';
  targets?: { name: string; sync: string; state: string; drift: string; observedAt: string }[];
  url?: string;
  reason?: string;
  observedAt?: string;
  createdAt?: string;
  mergedAt?: string;
  commit?: string;
};
const labels = {
  submitted: 'Submitted to Scaffolder.',
  unknown: 'No verified proposal receipt',
  unavailable: 'Git observation unavailable',
  closed: 'Closed without merge',
  merged: 'Merged',
  open: 'Open for review',
};
// A merged review with missing targets is still waiting for delivery evidence.
const terminal = (result: Result) =>
  result.state === 'closed' ||
  (result.state === 'merged' &&
    !!result.targets?.length &&
    result.targets.every(
      (n) =>
        n.sync === 'Synced' && ['Verified', 'No changes'].includes(n.state) && !stale(n.observedAt),
    ));
export function ProposalStatus({ id, call }: { id: string; call: Call }) {
  const { t } = useLanguage();
  const read = useCallback(
    async (signal: AbortSignal) => {
      const data = (await call('proposals/' + encodeURIComponent(id), undefined, signal)) as Result;
      if (!data || !Object.hasOwn(labels, data.state)) throw Error();
      return data;
    },
    [id, call],
  );
  const progress = useProgress(id, read, terminal);
  const { data, error } = progress;
  const old = stale(data?.observedAt);
  return (
    <div className="ia-proposal">
      <RefreshStatus {...progress} label="Refresh Git status" />
      {error && <p role="alert">{t(error)}</p>}
      {data && (
        <>
          <div role="status">
            <StatusBadge
              value={old ? 'Stale' : data.state}
              label={old ? 'Stale' : labels[data.state]}
            />
            <Guidance
              reason={
                old
                  ? 'unavailable'
                  : (data.reason ?? (data.state === 'submitted' ? 'awaitingReceipt' : data.state))
              }
            />
          </div>
          {data.createdAt && (
            <p>
              {t('PR or MR created')} · {data.createdAt}
            </p>
          )}
          {data.observedAt && (
            <p>
              {t('Observed at')} · {data.observedAt}
            </p>
          )}
          {data.commit && (
            <p>
              {data.mergedAt} · <code>{data.commit}</code>
            </p>
          )}
          {!old && data.url && /^https:\/\//.test(data.url) && (
            <a href={data.url} target="_blank" rel="noreferrer">
              {t('Review proposal')}
            </a>
          )}
          {data.targets?.map((row) => (
            <section key={row.name}>
              <strong>{row.name}</strong>
              {old || stale(row.observedAt) ? (
                <StatusBadge value="Stale" />
              ) : (
                <>
                  <p>
                    {t('Synchronization')} · <StatusBadge value={row.sync} />
                  </p>
                  <p>
                    {t('Execution')} · <StatusBadge value={row.state} />
                  </p>
                  <div>
                    {t('Drift')} · <Drift value={row.drift} />
                  </div>
                  {row.sync !== 'Synced' && <Guidance reason="awaitingSync" />}
                </>
              )}
              <small>{row.observedAt}</small>
            </section>
          ))}
          {data.state === 'merged' && !data.targets?.length && <Guidance reason="awaitingSync" />}
        </>
      )}
    </div>
  );
}
