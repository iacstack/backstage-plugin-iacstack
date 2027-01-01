import { useLanguage } from './language.js';
import { VersionBadges } from './OfferingCatalog.js';
import { useState } from 'react';
import { HostLink, traceTask } from './navigation.js';
import {
  Call,
  Detail,
  Row,
  Attempt,
  Records,
  Review,
  Step,
  technical,
  driftLabel,
  key,
  time,
  span,
  Retry,
  RetryRecord,
} from './model.js';
import { Badge, Pager, useRead } from './Portal.js';
type Props = { call: Call; row: Row; tick: number; tab: string; refresh: () => void };

function Steps({ call, base, uid, tick }: { call: Call; base: string; uid: string; tick: number }) {
  const { t } = useLanguage();
  const query = '?workflow=' + encodeURIComponent(uid);
  const result = useRead<Step[]>(call, base + 'steps' + query, tick);
  const [link, set] = useState('');
  const text = useRead<{
    content: string;
    truncated?: boolean;
    report?: { kind: string; add: number; change: number; replace: number; destroy: number };
  }>(call, link, 0);
  const row = (s: Step) => {
    const target = '&node=' + s.id;
    return (
      <div key={s.id} className="ia-step">
        <div className="ia-line">
          <Badge value={s.phase} />
          <b>{s.name}</b> {s.type} · {span(s.started, s.finished)}
          {s.logs && (
            <button onClick={() => set(base + 'logs' + query + target)}>
              {t('Last 160 lines')}
            </button>
          )}
          {s.artifacts?.map((a) => (
            <button key={a} onClick={() => set(base + 'artifact' + query + target + '&name=' + a)}>
              {a}
            </button>
          ))}
        </div>
        {link && new URLSearchParams(link.split('?')[1]).get('node') === s.id && (
          <div aria-live="polite" className="ia-read">
            <button onClick={() => set('')}>{t('Close evidence')}</button>
            {text.data?.truncated && (
              <p role="status">
                {t('Log truncated. Showing up to 160 complete lines and 48 KiB.')}
              </p>
            )}
            {text.data?.report?.kind === 'plan' && (
              <div className="ia-line" aria-label={t('Reported plan')}>
                <strong>
                  + {text.data.report.add} {t('add')}
                </strong>
                <strong>
                  ~ {text.data.report.change} {t('change')}
                </strong>
                <strong>
                  ± {text.data.report.replace} {t('replace')}
                </strong>
                <strong>
                  − {text.data.report.destroy} {t('destroy')}
                </strong>
              </div>
            )}
            <pre>{text.data?.content ?? (text.error ? t(text.error) : t('Loading…'))}</pre>
          </div>
        )}
      </div>
    );
  };
  const internal = result.data?.filter(technical) ?? [];
  return (
    <section>
      <h3>{t('Workflow steps')}</h3>
      {result.error
        ? t(result.error)
        : (result.data?.filter((s) => !technical(s)).map(row) ?? t('Loading steps…'))}
      {internal.length > 0 && (
        <details>
          <summary>
            {t('Technical nodes (')}
            {internal.length})
          </summary>
          {internal.map(row)}
        </details>
      )}
    </section>
  );
}
import { retained } from './model.js';
function History({ call, base, tick }: { call: Call; base: string; tick: number }) {
  const { t, language } = useLanguage();
  const { data, error } = useRead<{ partial: boolean; attempts: Attempt[] }>(
    call,
    base + 'history',
    tick,
  );
  const records = useRead<Records>(call, base + 'requests', tick);
  const [filter, setFilter] = useState(''),
    [date, since] = useState(''),
    [page, change] = useState(0),
    [uid, open] = useState('');
  const attempts =
    retained(data?.attempts ?? [], records.data)
      .filter(
        (a) =>
          (!date || (!!a.started && Date.parse(a.started) >= Date.parse(date))) &&
          [a.trigger, a.result, a.executor, a.request, a.name]
            .join(' ')
            .toLowerCase()
            .includes(filter.toLowerCase()),
      )
      .sort((a, b) => (b.started ?? '').localeCompare(a.started ?? '')) ?? [];
  return (
    <>
      <h3>{t('Retained executions')}</h3>
      <p>
        {t('Argo phases describe executor state. Infrastructure outcomes require a bound result.')}{' '}
        {data?.partial ? t('Partial history.') : ''}
      </p>
      <div className="ia-line">
        <input
          placeholder={t('Result, trigger or request')}
          onChange={(e) => {
            setFilter(e.target.value);
            change(0);
          }}
        />
        <label>
          {t('From')}{' '}
          <input
            type="date"
            onChange={(e) => {
              since(e.target.value);
              change(0);
            }}
          />
        </label>
      </div>
      {error
        ? t(error)
        : attempts.slice(page * 10, page * 10 + 10).map((a, i) => (
            <section className="ia-step" key={a.uid ?? i}>
              <button
                disabled={!a.uid || a.unavailable}
                onClick={() => open(uid === a.uid ? '' : (a.uid ?? ''))}
              >
                {a.name ?? t('Unknown attempt')}
              </button>{' '}
              {a.unavailable && t('Workflow unavailable ·') + ' '}
              <Badge value={a.executor ?? a.phase} /> {a.trigger ?? t('Unknown trigger')} ·{' '}
              {a.sequence ?? '—'} / {a.attempt ?? '—'} · {a.result ?? t('No retained result')}{' '}
              {a.reason}
              <p>
                {time(a.started, language)} → {time(a.finished, language)} ·{' '}
                {span(a.started, a.finished)} {t('· Revision')} {a.revision ?? '—'} {t('· Policy')}{' '}
                {a.policy ?? '—'} {t('· Approval')} {a.approval ?? '—'} {t('· Request')}{' '}
                {a.request ?? '—'}
              </p>
              {uid && uid === a.uid && <Steps key={uid} {...{ call, base, tick, uid }} />}
            </section>
          ))}
      {!attempts.length && !error && <p>{t('No retained attempts in this view.')}</p>}
      <Pager page={page} total={attempts.length} change={change} />
    </>
  );
}
function Requests({ call, base, tick }: { call: Call; base: string; tick: number }) {
  const { t, language } = useLanguage();
  const { data, error } = useRead<Records>(call, base + 'requests', tick);
  return (
    <>
      <h3>{t('Individual requests')}</h3>
      {error
        ? t(error)
        : data?.requests.length
          ? data.requests
              .slice()
              .sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''))
              .map((r) => (
                <section key={r.uid} className="ia-step">
                  <Badge value={r.phase} />{' '}
                  <b>
                    {r.kind ?? t('Run')} {r.name}
                  </b>{' '}
                  · {r.reason ?? t('Awaiting observation')}
                  <p>
                    {t('Created')} {time(r.created, language)} {t('· Accepted')}{' '}
                    {time(r.accepted, language)} {t('· Started')} {time(r.started, language)}{' '}
                    {t('· Finished')} {time(r.finished, language)}
                  </p>
                  <small>{r.workflow?.name}</small>
                </section>
              ))
          : t('No requests observed.')}
      {data?.decisions?.map((d) => (
        <p key={d.name}>
          {t('Submitted')} {t(d.decision)} · {time(d.submitted, language)} · Workflow {d.workflow}
        </p>
      ))}
      {data?.partial && <p role="alert">{t('Partial records')}</p>}
    </>
  );
}
export function RetryPanel({
  retry,
  attempt,
  submit,
  busy,
  record,
}: {
  retry?: Retry;
  attempt?: Attempt;
  submit: (body: Record<string, unknown>) => void;
  busy: boolean;
  record?: RetryRecord;
}) {
  const { t } = useLanguage();
  const p = retry?.previous;
  const tracked = record ?? retry?.record;
  return (
    <section>
      <h3>{t('Manual retry')}</h3>
      <p>
        {tracked ? t('Another retry') + ' ' : t('Availability') + ' '}
        <Badge value={retry?.state ?? t('Unavailable')} /> {retry?.reason}
        {retry?.eligible === true &&
          !p &&
          ' ' + t('· Controller eligibility alone does not authorize submission.')}
      </p>
      {p && retry?.state === 'Eligible' && (
        <>
          <p>
            {attempt?.namespace}/{p.workflow} {t('· Sequence')} {p.sequence} {t('/ attempt')}{' '}
            {p.attempt} · {attempt?.reason}
          </p>
          <p>
            {t('Execution UID')} <code>{p.workflowUID}</code> {t('· Intent')}{' '}
            <code>{p.intentHash}</code>
          </p>
          <p>
            {t(
              'The controller rechecks the failed attempt using its frozen inputs. Any required approval must be obtained again.',
            )}
          </p>
          <button
            disabled={busy || (!!record && record.previousUID === p.workflowUID)}
            onClick={() => submit({ action: 'retry', confirmed: true, previous: p })}
          >
            {t('Request retry')}
          </button>
        </>
      )}
      {tracked && (
        <div className="ia-step ia-receipt" role="status">
          <b>{t('Retry request')}</b> <Badge value={tracked.phase} /> {tracked.name} ·{' '}
          {tracked.reason ?? t('Awaiting observation')}
          <p>
            {t('Previous UID')} {tracked.previousUID} {t('· Request UID')} {tracked.uid}
          </p>
          {tracked.workflow && (
            <p>
              {t('Reserved execution')} {tracked.workflow} {t('· Sequence')} {tracked.sequence}{' '}
              {t('/ attempt')} {tracked.attempt} · UID {tracked.workflowUID ?? t('pending')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
function Actions({
  call,
  row,
  refresh,
  tab,
  detail: d,
  tick,
}: {
  call: Call;
  row: Row;
  refresh: () => void;
  tab: string;
  detail: Detail;
  tick: number;
}) {
  const { t, language } = useLanguage();
  const base = key(row) + '/';
  const [receipt, track] = useState('');
  const tracked = useRead<RetryRecord>(call, receipt, tick);
  const [values, edit] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [message, report] = useState(''),
    [review, show] = useState<Review & { snapshot: string }>(),
    [confirm, setConfirm] = useState(''),
    [keyId, newKey] = useState(() => crypto.randomUUID());
  async function submit(body: Record<string, unknown>) {
    if (
      busy ||
      !window.confirm(
        [
          t(String(body.decision ?? body.action)),
          row.cluster,
          row.namespace,
          row.name,
          row.environment,
          body.action === 'retry' && d.retry?.previous
            ? [
                t('Failed execution') +
                  ' ' +
                  d.attempt?.namespace +
                  '/' +
                  d.retry.previous.workflow,
                'UID ' + d.retry.previous.workflowUID,
                t('Sequence') +
                  ' ' +
                  d.retry.previous.sequence +
                  ' ' +
                  t('/ attempt') +
                  ' ' +
                  d.retry.previous.attempt,
                t('Stack UID') + ' ' + row.uid + ' ' + t('· generation') + ' ' + d.row.generation,
                t('Intent') + ' ' + d.retry.previous.intentHash,
                t('Reuse the frozen inputs of this attempt.'),
              ].join('\n')
            : JSON.stringify(body.overrides ?? body.slot ?? body.planID),
          body.action === 'check'
            ? t('Request one isolated inspection without provider writes?')
            : t(
                'Submit one request for controller evaluation? This can cause an infrastructure change.',
              ),
        ].join('\n'),
      )
    )
      return;
    setBusy(true);
    try {
      const r = (await call(base + 'commands', { ...body, snapshot: d.snapshot })) as {
        name?: string;
        uid?: string;
        binding?: string;
        sequence?: number;
      };
      if (body.action === 'retry' && r.name && r.uid && r.binding)
        track(
          base + 'retry?' + new URLSearchParams({ name: r.name, uid: r.uid, binding: r.binding }),
        );
      report(
        t('Submitted') +
          ' ' +
          (r.name ?? t('sequence') + ' ' + r.sequence) +
          (r.uid ? ' · UID ' + r.uid : '') +
          t('. Watch Requests and Execution for acceptance and outcome.'),
      );
      newKey(crypto.randomUUID());
      show(undefined);
      edit({});
      setConfirm('');
    } catch (e) {
      report(
        t((e as Error).message) + ' ' + t('Inspect existing records. No automatic resubmission.'),
      );
    } finally {
      refresh();
      setBusy(false);
    }
  }
  const slot = d.slot;
  return (
    <>
      <div role="status">{receipt && tracked.data ? '' : message}</div>
      {tab === 'Requests' && (
        <>
          <h3>{t('Read-only inspection')}</h3>
          {d.canCheck ? (
            <button disabled={busy} onClick={() => submit({ action: 'check', key: keyId })}>
              {t('Request check')}
            </button>
          ) : (
            <p>
              {t(
                'Check unavailable. A verified checker, current target and separate permission are required.',
              )}
            </p>
          )}
          <h3>{t('Reconcile slot')}</h3>
          <p>
            {slot?.state ?? t('Unavailable')} {t('· Sequence')} {slot?.sequence ?? '—'}{' '}
            {t('· Last accepted')} {slot?.last?.sequence ?? '—'} ·{' '}
            {time(slot?.last?.acceptedAt, language)} · {slot?.last?.workflow}
          </p>
          {d.canReconcile && slot && (
            <button
              disabled={busy}
              onClick={() =>
                submit({
                  action: 'reconcile',
                  slot: { uid: slot.uid, sequence: slot.sequence, version: slot.version },
                })
              }
            >
              {t('Request reconciliation')}
            </button>
          )}
          <h3>{t('New individual run')}</h3>
          {d.choices ? (
            <div className="ia-line">
              {Object.entries(d.choices).map(([k, list]) => (
                <label key={k}>
                  {k}{' '}
                  <select
                    value={values[k] ?? ''}
                    onChange={(e) => edit({ ...values, [k]: e.target.value })}
                  >
                    <option value="">{t('Choose…')}</option>
                    {list.map((v) => (
                      <option key={JSON.stringify(v)} value={JSON.stringify(v)}>
                        {JSON.stringify(v)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                className="primary"
                disabled={busy || Object.keys(d.choices).some((k) => !values[k])}
                onClick={() =>
                  submit({
                    action: 'run',
                    key: keyId,
                    overrides: Object.fromEntries(
                      Object.entries(values).map(([k, v]) => [k, JSON.parse(v)]),
                    ),
                  })
                }
              >
                {t('Submit run')}
              </button>
            </div>
          ) : (
            <p>{t('Unavailable for this target or identity.')}</p>
          )}
          <RetryPanel
            retry={d.retry}
            attempt={d.attempt}
            submit={submit}
            busy={busy}
            record={tracked.data}
          />
          {tracked.error && (
            <p role="alert">
              {t('Retry outcome unconfirmed.')} {t(tracked.error)}
            </p>
          )}
        </>
      )}
      {tab === 'Governance' && (
        <>
          {!d.managed ? (
            <p>{t('No eligible managed review. Native suspension cannot be resumed here.')}</p>
          ) : (
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setConfirm('');
                edit({});
                show(undefined);
                try {
                  show({ ...((await call(base + 'review')) as Review), snapshot: d.snapshot });
                } catch (e) {
                  report(t((e as Error).message));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t('Open authorized plan')}
            </button>
          )}
          {review &&
            (!d.managed || review.snapshot !== d.snapshot ? (
              <p role="alert">{t('Snapshot changed. Review the current plan again.')}</p>
            ) : (
              <>
                <p>
                  Workflow {review.workflow} {t('· Gate')} {review.gate} {t('· Expires')}{' '}
                  {time(review.expires, language)}
                </p>
                <p>
                  {review.verified
                    ? t('Report digest verified')
                    : t('Independent report digest unavailable')}
                </p>
                <pre>{review.content}</pre>
                <p>
                  {t('Plan ID')} <code>{review.planID}</code>
                </p>
                {d.canDecide && (
                  <div className="ia-review">
                    <label>
                      {t('Confirm the reviewed plan ID')}{' '}
                      <input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                    </label>
                    {review.required.map((k) => (
                      <label key={k}>
                        {k === 'chg' ? t('Change ticket (CHG)') : k}{' '}
                        <input
                          maxLength={160}
                          onChange={(e) => edit({ ...values, [k]: e.target.value })}
                        />
                      </label>
                    ))}
                    <div className="ia-line">
                      {['Reject', 'Approve'].map((decision) => (
                        <button
                          key={decision}
                          disabled={
                            busy ||
                            confirm !== review.planID ||
                            Date.now() >= Date.parse(review.expires) ||
                            (decision === 'Approve' &&
                              review.required.some((k) => !values[k]?.trim()))
                          }
                          onClick={() =>
                            submit({
                              action: 'decide',
                              decision,
                              fields: decision === 'Reject' ? {} : values,
                              planID: review.planID,
                              receipt: review.receipt,
                              confirmed: true,
                            })
                          }
                        >
                          {t(decision)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ))}
        </>
      )}
    </>
  );
}
export function Operations(props: Props) {
  const { t, language } = useLanguage();
  const { row, call, tab, tick } = props,
    base = key(row) + '/';
  const { data: d, error } = useRead<Detail>(call, base + 'status', tick);
  if (!d) return <p>{error ? t(error) : t('Loading stack…')}</p>;
  const r = d.row,
    a = d.attempt;
  return (
    <section className="ia-card">
      {!d.runtime && (
        <p role="alert">
          {t('Controller version or deployment could not be verified. Actions unavailable.')}
        </p>
      )}
      {tab === 'Overview' && (
        <>
          <h3>{t('Stack details')}</h3>
          {d.capabilities ? (
            <p>
              {d.capabilities.engine === 'tekton' ? 'Tekton' : 'Argo'} · {d.capabilities.claim}{' '}
              {t('· Retry')} {d.capabilities.retry ? t('supported') : t('unavailable')}{' '}
              {t('· Review digest')} {d.capabilities.reviewDigest ? t('required') : t('optional')}{' '}
              {t('· Check')} {d.capabilities.check ? t('supported') : t('unavailable')}
            </p>
          ) : (
            <p>{t('Runner capabilities unverified. Actions unavailable.')}</p>
          )}
          <div className="ia-grid">
            {Object.entries({
              'Workflow alias': r.workflow,
              Generation: r.generation,
              Reconciliation: r.mode,
              Lifecycle: d.lifecycle,
              Drift: t(driftLabel(r)),
              Condition: r.condition,
              Reason: r.reason,
              'Condition since': time(r.since, language),
              'Last check': time(r.lastCheck, language),
              'Last success': time(r.lastSuccess, language),
              Policy: r.policy,
              Approval: r.approval,
              Workflow: r.workflowName,
              'Stack UID': r.uid,
            }).map(([k, v]) => (
              <div key={k}>
                <small>{t(k)}</small>
                {v ?? '—'}
              </div>
            ))}
          </div>
          {d.publications &&
            Object.entries(d.publications).map(
              ([key, p]) =>
                p && (
                  <section key={key} className="of-section">
                    <h4>
                      {key === 'outputs' ? t('Public outputs') : t('Execution metadata')} ·{' '}
                      {t(p.state)}
                    </h4>
                    {key === 'executionData' && (
                      <small>
                        {t('For information only. This data cannot supply another stack.')}
                      </small>
                    )}
                    {p.source && (
                      <p>
                        {t('Generation')} {p.source.generation} {t('· Sequence')}{' '}
                        {p.source.sequence} · {time(p.source.observedAt, language)}{' '}
                        {t('· Workflow UID')} <code>{p.source.workflowUID}</code>
                      </p>
                    )}
                    <div className="ia-grid">
                      {p.declared.map((name) => (
                        <div key={name}>
                          <small>{name}</small>
                          <code>
                            {p.values && Object.hasOwn(p.values, name)
                              ? JSON.stringify(p.values[name])
                              : p.state === 'Collected'
                                ? t('Missing')
                                : '—'}
                          </code>
                        </div>
                      ))}
                    </div>
                  </section>
                ),
            )}
          {d.source ? (
            <p>
              <a href={d.source.repository}>{d.source.repository}</a> / {d.source.path} ·{' '}
              {d.source.version}
            </p>
          ) : (
            <p>{t('Source details unpublished.')}</p>
          )}
        </>
      )}
      {tab === 'Execution' && (
        <>
          <h3>{t('Current attempt')}</h3>
          {a ? (
            <>
              <p>
                {a.name} · {a.trigger} {t('· Sequence')} {a.sequence} {t('/ attempt')} {a.attempt} ·{' '}
                <Badge value={a.phase} />
              </p>
              <p>
                {t('Scheduled')} {time(a.scheduled, language)} {t('· Finished')}{' '}
                {time(a.finished, language)} · {a.result} {a.reason}
              </p>
              {a.closure && (
                <p>
                  {t('Closure')} {a.closure}{' '}
                  {a.observationEnded &&
                    t('· Observation ended') + ' ' + time(a.observationEnded, language)}
                </p>
              )}
              {a.uid && <Steps key={a.uid} {...{ base, call, tick }} uid={a.uid} />}
            </>
          ) : (
            <p>{t('No authorized execution record.')}</p>
          )}
        </>
      )}
      {tab === 'History' &&
        (d.history ? <History {...{ base, call, tick }} /> : t('History unavailable.'))}
      {tab === 'Governance' && (
        <>
          <Governance row={r} managed={d.managed} />
          {d.policyReport && <Rules {...{ base, call, tick }} />}
          <p>
            {t('Current grant')} {a?.grant ? t('observed') : t('unconfirmed')} {t('· Claim')}{' '}
            {a?.claim ? t('observed') : t('unconfirmed')}
          </p>
        </>
      )}
      {d.trace && ['Overview', 'Requests'].includes(tab) && <Links {...{ base, call, tick }} />}
      {['Requests', 'Governance'].includes(tab) && <Actions {...props} detail={d} />}
      {tab === 'Requests' && d.requests && <Requests {...{ base, call, tick }} />}
    </section>
  );
}
export function Governance({ row: r, managed }: { row: Row; managed: boolean }) {
  const { t, language } = useLanguage();
  return (
    <div className="ia-governance">
      {r.controls && (
        <div>
          <h3>{t('Execution controls')}</h3>
          <dl>
            {Object.entries(r.controls).map(([key, value]) => (
              <div key={key}>
                <dt>{t(key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div>
        <h3>{t('Human review')}</h3>
        <Badge value={r.approval} />
        <p>
          {managed
            ? t('Managed manual gate')
            : r.approval === 'Pending'
              ? t('Approval pending · Origin unverified')
              : t('No eligible review for this identity')}
        </p>
        {r.deadline && (
          <small>
            {t('Deadline')} {time(r.deadline, language)}
          </small>
        )}
      </div>
      <div>
        <h3>{t('Policy evaluation')}</h3>
        <Badge value={r.policy} />
        <p>
          {r.policy === 'Unknown'
            ? t('No verified decision for this attempt. A manual gate may still apply.')
            : r.policy === 'RequireApproval'
              ? t('Policy recommends human review.')
              : r.policy === 'Deny'
                ? t('Policy denied this attempt.')
                : t('Policy permits automatic execution.')}{' '}
          {r.policy !== 'Unknown' && r.policyReason}
        </p>
      </div>
    </div>
  );
}
type EvidenceProps = { call: Call; base: string; tick: number };
function Rules({ call, base, tick }: EvidenceProps) {
  const { t } = useLanguage();
  const { data } = useRead<{ rules?: { id: string; severity: string }[] }>(
    call,
    base + 'policy',
    tick,
  );
  if (!data?.rules?.length) return <p>{t('No verified rule details.')}</p>;
  return (
    <ul>
      {data.rules.map((rule, i) => (
        <li key={i}>
          {rule.id} · {rule.severity}
        </li>
      ))}
    </ul>
  );
}
function Links({ call, base, tick }: EvidenceProps) {
  const { t } = useLanguage();
  const { data, error } = useRead<{
    commit?: string;
    revision?: string;
    task?: string;
    proposal?: string;
    application?: string;
    workflow?: string;
    lifecycle?: { id: string; version: string; newer: boolean; deprecated: boolean | null };
  }>(call, base + 'trace', tick);
  return (
    <section>
      <h3>{t('GitOps provenance')}</h3>
      {error ? (
        <p>{t('Origin unverified')}</p>
      ) : !data ? (
        <p>{t('Checking evidence…')}</p>
      ) : (
        <>
          <div className="ia-line">
            {data.lifecycle ? (
              <>
                <strong>{data.lifecycle.id}</strong>
                <VersionBadges status={data.lifecycle} />
              </>
            ) : (
              <small>{t('Catalog version unverified')}</small>
            )}
          </div>
          <p className="ia-line">
            {data.proposal ? (
              <a href={data.proposal}>{t('Originating PR / MR')}</a>
            ) : (
              <small>{t('Proposal unverified')}</small>
            )}
            {data.task && (
              <HostLink to={{ task: traceTask(data.task) ?? '' }}>{t('Scaffolder task')}</HostLink>
            )}
            {data.commit && (
              <a href={data.commit}>
                {t('Git commit')} {data.revision?.slice(0, 12)}
              </a>
            )}
            {data.application ? (
              <a href={data.application}>{t('Observed sync')}</a>
            ) : (
              <small>{t('Sync unverified')}</small>
            )}
            {data.workflow && <a href={data.workflow}>{t('Executor workflow')}</a>}
          </p>
        </>
      )}
    </section>
  );
}
