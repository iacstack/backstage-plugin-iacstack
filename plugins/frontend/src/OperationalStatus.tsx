import { useLanguage } from './language.js';
export type Operational = Record<string, string | undefined>;
const primary = {
  status: 'Status',
  approval: 'Plan decision',
  drift: 'Drift',
  owner: 'Owner',
  nextAction: 'Next action',
};
const details = {
  reason: 'Reason',
  phase: 'Execution phase',
  review: 'Review',
  delivery: 'Decision delivery',
  authorization: 'Write authorization',
  closure: 'Closure',
  effect: 'Effect',
  retry: 'Retry',
  policy: 'Policy',
  outputs: 'Outputs',
  comparison: 'Comparison',
  executionData: 'Execution data',
};
export function OperationalStatus({ data, old }: { data: Operational; old?: boolean }) {
  const { t } = useLanguage();
  if (old || data.evidence !== 'Current')
    return <p>Controller · {t(old || data.evidence === 'Stale' ? 'Stale' : 'Unknown')}</p>;
  const rows = (keys: Record<string, string>) =>
    Object.entries(keys).map(([key, label]) => (
      <li key={key}>
        {t(label)} · {t(data[key] ?? 'Unknown')}
      </li>
    ));
  return (
    <section>
      <strong>Controller · 0.9.1</strong>
      <ul>
        {rows(primary)}
        {data.createdAt && (
          <li>
            {t('Stack age')} ·{' '}
            {Math.max(0, Math.floor((Date.now() - Date.parse(data.createdAt)) / 60000))} min
          </li>
        )}
      </ul>
      <details>
        <summary>{t('Operational details')}</summary>
        <ul>{rows(details)}</ul>
      </details>
    </section>
  );
}
