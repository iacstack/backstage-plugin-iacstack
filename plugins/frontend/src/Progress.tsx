import { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, CircleX, Clock3, RefreshCw } from 'lucide-react';
import { useLanguage } from './language.js';

export function stale(time?: string) {
  if (!time) return false;
  const age = Date.now() - Date.parse(time);
  return !Number.isFinite(age) || age >= 300000;
}

type Progress<T> = {
  key: string;
  data?: T;
  error?: string;
  busy: boolean;
  finished?: boolean;
  lastRead?: number;
  retryAt?: number;
};
type Reader<T> = (signal: AbortSignal, previous?: T, child?: string) => Promise<T>;

// One read at a time per view. A manual refresh requests another observation,
// never a dispatch, even after a write with an unknown outcome.
export function useProgress<T>(key: string, read: Reader<T>, terminal: (result: T) => boolean) {
  const [state, set] = useState<Progress<T>>({ key, busy: true });
  const refresh = useRef<(child?: string) => void>(() => {});
  const [, age] = useState(0);
  useEffect(() => {
    if (!key) return;
    let stopped = false,
      finished = false,
      active = false,
      failures = 0,
      retryAt = 0,
      lastRead: number | undefined,
      previous: T | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const signal = controller.signal;
    async function run(child?: string) {
      if (signal.aborted || active || document.hidden) return;
      clearTimeout(timeout);
      const remaining = retryAt - Date.now();
      if (remaining > 0) {
        timeout = setTimeout(() => void run(), remaining);
        return;
      }
      active = true;
      set({ key, data: previous, busy: true, lastRead });
      let delay = 12000;
      try {
        const data = await read(signal, previous, child);
        if (signal.aborted) return;
        previous = data;
        finished = terminal(data);
        stopped = false;
        failures = 0;
        lastRead = Date.now();
        set({ key, data, busy: false, lastRead, finished });
      } catch (error) {
        if (signal.aborted) return;
        const { status, retryAfter } = (error ?? {}) as { status?: number; retryAfter?: number };
        stopped = status !== undefined && [400, 401, 403, 404, 422].includes(status);
        finished = false;
        const message =
          status === 401
            ? 'Sign in again.'
            : status === 403
              ? 'Permission denied.'
              : status === 404
                ? 'Record or evidence unavailable.'
                : status === 400
                  ? 'Check the submitted fields.'
                  : status === 429
                    ? 'Rate limit reached. Wait before refreshing.'
                    : 'Observation unavailable. Refresh or ask the platform team. Do not resubmit.';
        previous = undefined;
        if (stopped) lastRead = undefined;
        retryAt = retryAfter ? Date.now() + retryAfter : 0;
        set({ key, error: message, busy: false, lastRead, retryAt });
        failures++;
        delay = Math.max(retryAfter ?? 0, Math.min(60000, 12000 * 2 ** failures));
      } finally {
        active = false;
        if (!signal.aborted && !stopped && !finished && !document.hidden)
          timeout = setTimeout(() => void run(), delay);
      }
    }
    function visibility() {
      clearTimeout(timeout);
      if (!document.hidden && !stopped && !finished) void run();
    }
    refresh.current = run;
    document.addEventListener('visibilitychange', visibility);
    const clock = setInterval(() => {
      if (!document.hidden) age((n) => n + 1);
    }, 5000);
    void run();
    return () => {
      controller.abort();
      clearTimeout(timeout);
      clearInterval(clock);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [key, read, terminal]);
  return {
    ...(state.key === key ? state : ({ key, busy: true } as Progress<T>)),
    refresh: (child?: string) => refresh.current(child),
  };
}

export function RefreshStatus({
  busy,
  refresh,
  lastRead,
  finished,
  error,
  retryAt,
  label = 'Refresh',
}: {
  busy: boolean;
  refresh: () => void;
  lastRead?: number;
  retryAt?: number;
  finished?: boolean;
  error?: string;
  label?: string;
}) {
  const { t, language } = useLanguage();
  const desc = useId();
  const waiting = !!retryAt && retryAt > Date.now();
  return (
    <div className="ia-refresh">
      <button
        type="button"
        aria-describedby={desc}
        disabled={busy || waiting}
        onClick={() => refresh()}
      >
        <RefreshCw aria-hidden="true" />
        {t(label)}
      </button>
      <small id={desc}>
        {waiting
          ? t('Refresh available at') + ' ' + new Date(retryAt).toLocaleTimeString(language)
          : busy
            ? t('Refreshing…')
            : finished
              ? t('Final status · manual refresh')
              : !error
                ? t('Live · 12s')
                : t('Observation interrupted')}
        {lastRead && (
          <>
            {' '}
            · {t('Last successful read')} {new Date(lastRead).toLocaleTimeString(language)}
          </>
        )}
        {' · '}
        {t('Observations become stale after 5 minutes.')}
      </small>
    </div>
  );
}

const reasons: Record<string, string> = {
  scmDenied:
    'SCM permission denied. Ask the repository owner to verify access before resubmitting.',
  taskFailed:
    'Scaffolder failed. Ask the platform team to check the task and existing receipts. Do not resubmit.',
  awaitingReceipt:
    'Awaiting a receipt. The platform team can check the queue. Refresh without resubmitting.',
  observationConflict:
    'The observation is stale or conflicts with the current resource. Refresh and ask the platform team to check its identity and generation. Do not resubmit.',
  attemptsDenied:
    'Access to attempt history is denied. Ask the platform team to check your history permission.',
  attemptsDisabled:
    'The Controller has disabled attempt history. Use the current status and delivery history.',
  attemptsExpired: 'Retained attempts have expired. Check the current status and delivery history.',
  attemptsUnavailable:
    'Attempt history is unavailable. Refresh or ask the platform team to check the Controller.',
  clusterDenied:
    'Cluster access denied. Ask the platform team to check your scope and permissions.',
  unavailable: 'Observation unavailable. Refresh or ask the platform team. Do not resubmit.',
  unknown: 'Outcome unknown. Ask the platform team to reconcile the receipt before resubmitting.',
  awaitingSync: 'Synchronization unconfirmed. Ask the GitOps owner to check the merged revision.',
  uncertain:
    'Delivery unconfirmed. Ask the platform team to verify the existing receipt. Do not resubmit.',
  registered: 'Task not confirmed. Ask the platform team to check the queue. Do not resubmit.',
  queued: 'Task queued. Wait for the receipt or ask the platform team to check the queue.',
  received: 'Request received. Wait for a delivery receipt. Do not resubmit.',
  refused:
    'Delivery refused. Ask the platform team to verify permissions and the approved destination.',
  partial:
    'Partial delivery. The platform team must reconcile each resource. Keep accepted resources and do not resubmit.',
  open: 'An independent reviewer must review the proposed changes in Git.',
  closed: 'Review closed without merge. Check the decision with the repository owner.',
  blocked: 'Ask the platform team to check the dependency and the latest plan.',
  idle: 'Waiting for a trigger. Ask an authorized operator to check the execution policy.',
  suspended: 'Ask the platform team to review why reconciliation was suspended.',
  pending: 'The Controller is waiting. Ask the platform team to check the dependencies.',
  running: 'Execution is in progress. Wait for the Controller to verify the result.',
  Applying: 'Execution is in progress. Wait for the Controller to verify the result.',
  'Authorization requested':
    'Waiting for technical authorization. Ask the platform team to check the gate.',
  failed: 'Ask the operator to inspect the failed attempt and verify retry eligibility.',
};
export function Guidance({ reason }: { reason?: string }) {
  const { t } = useLanguage();
  if (!reason || !Object.hasOwn(reasons, reason)) return null;
  return <p className="ia-next-action">{t(reasons[reason])}</p>;
}

const driftHints: Record<string, string> = {
  'N/A': 'Drift checks do not apply to this mode.',
  Unknown: 'There is no current verified observation.',
  Stale: 'The observation no longer represents the current resource.',
  'Not reported': 'The source did not report a drift result.',
  Detected: 'The observed resource differs from its desired state.',
};
export function Drift({ value }: { value: string }) {
  const { t } = useLanguage();
  return Object.hasOwn(driftHints, value) ? (
    <details className="ia-drift">
      <summary>{t(value)}</summary>
      {t(driftHints[value])}
    </details>
  ) : (
    <>{t(value)}</>
  );
}

export function StatusBadge({ value, label = value }: { value: string; label?: string }) {
  const { t } = useLanguage();
  const [tone, Icon] = /^(verified|synced|no changes)$/i.test(value)
    ? (['good', CheckCircle2] as const)
    : /^(failed|flowFailed|refused|denied|deny|rejected|closed|blocked|taskFailed|clusterDenied|scmDenied)$/i.test(
          value,
        )
      ? (['bad', CircleX] as const)
      : /^(running|applying|pending|queued|registered|received|submitted|open|planning|authorization requested|approved|merged|proposed|mrCreated|prCreated|accepted|decision accepted)$/i.test(
            value,
          )
        ? (['live', Clock3] as const)
        : (['warn', CircleAlert] as const);
  return (
    <span className={'ia-badge ia-status ' + tone}>
      <Icon aria-hidden="true" />
      {t(label)}
    </span>
  );
}
