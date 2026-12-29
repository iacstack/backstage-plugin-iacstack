import { useEffect, useState } from 'react';
import { useLanguage } from './language.js';
import type { Call } from './model.js';

type Result = {
  state: 'submitted' | 'unknown' | 'unavailable' | 'closed' | 'merged' | 'open';
  targets?: { name: string; sync: string; state: string; drift: string; observedAt: string }[];
  url?: string;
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
export function ProposalStatus({ id, call }: { id: string; call: Call }) {
  const { t } = useLanguage();
  const [tick, refresh] = useState(0),
    [data, set] = useState<Result>(),
    [stale, age] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    set(undefined);
    age(false);
    call('proposals/' + encodeURIComponent(id), undefined, controller.signal)
      .then((raw) => {
        if (controller.signal.aborted) return;
        const r = raw as Result;
        if (!r || !Object.hasOwn(labels, r.state)) throw Error();
        set(r);
        if (r.observedAt)
          timer = setTimeout(
            () => age(true),
            Math.max(0, Date.parse(r.observedAt) + 300000 - Date.now()),
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ state: 'unavailable' });
      });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, call, tick]);
  return (
    <div className="ia-proposal">
      <div role="status">
        {data && (
          <>
            {data.createdAt && (
              <p>
                {t('PR created')} · {data.createdAt}
              </p>
            )}
            <strong>{t(labels[data.state])}</strong>
            {data.observedAt && (
              <p>
                {t('Observed at')} · {data.observedAt} {stale && t('Stale')}
              </p>
            )}
            {data.commit && (
              <p>
                {data.mergedAt} · <code>{data.commit}</code>
              </p>
            )}
            {!stale && data.url && /^https:\/\//.test(data.url) && (
              <a href={data.url} target="_blank" rel="noreferrer">
                {t('Review proposal')}
              </a>
            )}
            {data.targets?.map((row) => (
              <p key={row.name}>
                <strong>{row.name}</strong>
                <br />
                {t('Synchronization')} · {t(row.sync)}
                <br />
                {t('Execution')} · {t(row.state)}
                <br />
                {t('Drift')} · {t(row.drift)}
                <br />
                {row.observedAt}
              </p>
            ))}
            {data.state === 'merged' && !data.targets?.length && (
              <p>
                {t(
                  'Sync and execution unconfirmed here. Ask the platform team to verify the revision in Operations.',
                )}
              </p>
            )}
          </>
        )}
      </div>
      <button
        disabled={!data}
        type="button"
        onClick={() => {
          set(undefined);
          refresh((n) => n + 1);
        }}
      >
        {t('Refresh Git status')}
      </button>
    </div>
  );
}
