import { VersionBadges } from './OfferingCatalog.js';
import { useState } from 'react';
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
            <button onClick={() => set(base + 'logs' + query + target)}>Last 160 lines</button>
          )}
          {s.artifacts?.map((a) => (
            <button key={a} onClick={() => set(base + 'artifact' + query + target + '&name=' + a)}>
              {a}
            </button>
          ))}
        </div>
        {link && new URLSearchParams(link.split('?')[1]).get('node') === s.id && (
          <div aria-live="polite" className="ia-read">
            <button onClick={() => set('')}>Close evidence</button>
            {text.data?.truncated && (
              <p role="status">Log truncated. Showing up to 160 complete lines and 48 KiB.</p>
            )}
            {text.data?.report?.kind === 'plan' && (
              <div className="ia-line" aria-label="Reported plan">
                <strong>+ {text.data.report.add} add</strong>
                <strong>~ {text.data.report.change} change</strong>
                <strong>± {text.data.report.replace} replace</strong>
                <strong>− {text.data.report.destroy} destroy</strong>
              </div>
            )}
            <pre>{text.data?.content ?? text.error ?? 'Loading…'}</pre>
          </div>
        )}
      </div>
    );
  };
  const internal = result.data?.filter(technical) ?? [];
  return (
    <section>
      <h3>Workflow steps</h3>
      {result.error ?? result.data?.filter((s) => !technical(s)).map(row) ?? 'Loading steps…'}
      {internal.length > 0 && (
        <details>
          <summary>Technical nodes ({internal.length})</summary>
          {internal.map(row)}
        </details>
      )}
    </section>
  );
}
import { retained } from './model.js';
function History({ call, base, tick }: { call: Call; base: string; tick: number }) {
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
      <h3>Retained executions</h3>
      <p>
        Argo phases describe executor state. Infrastructure outcomes require a bound result.{' '}
        {data?.partial ? 'Partial history.' : ''}
      </p>
      <div className="ia-line">
        <input
          placeholder="Result, trigger or request"
          onChange={(e) => {
            setFilter(e.target.value);
            change(0);
          }}
        />
        <label>
          From{' '}
          <input
            type="date"
            onChange={(e) => {
              since(e.target.value);
              change(0);
            }}
          />
        </label>
      </div>
      {error ??
        attempts.slice(page * 10, page * 10 + 10).map((a, i) => (
          <section className="ia-step" key={a.uid ?? i}>
            <button
              disabled={!a.uid || a.unavailable}
              onClick={() => open(uid === a.uid ? '' : (a.uid ?? ''))}
            >
              {a.name ?? 'Unknown attempt'}
            </button>{' '}
            {a.unavailable && 'Workflow unavailable · '}
            <Badge value={a.executor ?? a.phase} /> {a.trigger ?? 'Unknown trigger'} ·{' '}
            {a.sequence ?? '—'} / {a.attempt ?? '—'} · {a.result ?? 'No retained result'} {a.reason}
            <p>
              {time(a.started)} → {time(a.finished)} · {span(a.started, a.finished)} · Revision{' '}
              {a.revision ?? '—'} · Policy {a.policy ?? '—'} · Approval {a.approval ?? '—'} ·
              Request {a.request ?? '—'}
            </p>
            {uid && uid === a.uid && <Steps key={uid} {...{ call, base, tick, uid }} />}
          </section>
        ))}
      {!attempts.length && !error && <p>No retained attempts in this view.</p>}
      <Pager page={page} total={attempts.length} change={change} />
    </>
  );
}
function Requests({ call, base, tick }: { call: Call; base: string; tick: number }) {
  const { data, error } = useRead<Records>(call, base + 'requests', tick);
  return (
    <>
      <h3>Individual requests</h3>
      {error ??
        (data?.requests.length
          ? data.requests
              .slice()
              .sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''))
              .map((r) => (
                <section key={r.uid} className="ia-step">
                  <Badge value={r.phase} />{' '}
                  <b>
                    {r.kind ?? 'Run'} {r.name}
                  </b>{' '}
                  · {r.reason ?? 'Awaiting observation'}
                  <p>
                    Created {time(r.created)} · Accepted {time(r.accepted)} · Started{' '}
                    {time(r.started)} · Finished {time(r.finished)}
                  </p>
                  <small>{r.workflow?.name}</small>
                </section>
              ))
          : 'No requests observed.')}
      {data?.decisions?.map((d) => (
        <p key={d.name}>
          Submitted {d.decision} · {time(d.submitted)} · Workflow {d.workflow}
        </p>
      ))}
      {data?.partial && <p role="alert">Partial records</p>}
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
  const p = retry?.previous;
  const tracked = record ?? retry?.record;
  return (
    <section>
      <h3>Manual retry</h3>
      <p>
        {tracked ? 'Another retry ' : 'Availability '}
        <Badge value={retry?.state ?? 'Unavailable'} /> {retry?.reason}
        {retry?.eligible === true &&
          !p &&
          ' · Controller eligibility alone does not authorize submission.'}
      </p>
      {p && retry?.state === 'Eligible' && (
        <>
          <p>
            {attempt?.namespace}/{p.workflow} · Sequence {p.sequence} / attempt {p.attempt} ·{' '}
            {attempt?.reason}
          </p>
          <p>
            Execution UID <code>{p.workflowUID}</code> · Intent <code>{p.intentHash}</code>
          </p>
          <p>
            The controller rechecks the failed attempt using its frozen inputs. Any required
            approval must be obtained again.
          </p>
          <button
            disabled={busy || (!!record && record.previousUID === p.workflowUID)}
            onClick={() => submit({ action: 'retry', confirmed: true, previous: p })}
          >
            Request retry
          </button>
        </>
      )}
      {tracked && (
        <div className="ia-step ia-receipt" role="status">
          <b>Retry request</b> <Badge value={tracked.phase} /> {tracked.name} ·{' '}
          {tracked.reason ?? 'Awaiting observation'}
          <p>
            Previous UID {tracked.previousUID} · Request UID {tracked.uid}
          </p>
          {tracked.workflow && (
            <p>
              Reserved execution {tracked.workflow} · Sequence {tracked.sequence} / attempt{' '}
              {tracked.attempt} · UID {tracked.workflowUID ?? 'pending'}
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
          String(body.decision ?? body.action),
          row.cluster,
          row.namespace,
          row.name,
          row.environment,
          body.action === 'retry' && d.retry?.previous
            ? [
                'Failed execution ' + d.attempt?.namespace + '/' + d.retry.previous.workflow,
                'UID ' + d.retry.previous.workflowUID,
                'Sequence ' + d.retry.previous.sequence + ' / attempt ' + d.retry.previous.attempt,
                'Stack UID ' + row.uid + ' · generation ' + d.row.generation,
                'Intent ' + d.retry.previous.intentHash,
                'Reuse the frozen inputs of this attempt.',
              ].join('\n')
            : JSON.stringify(body.overrides ?? body.slot ?? body.planID),
          body.action === 'check'
            ? 'Request one isolated inspection without provider writes?'
            : 'Submit one request for controller evaluation? This can cause an infrastructure change.',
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
        'Submitted ' +
          (r.name ?? 'sequence ' + r.sequence) +
          (r.uid ? ' · UID ' + r.uid : '') +
          '. Watch Requests and Execution for acceptance and outcome.',
      );
      newKey(crypto.randomUUID());
      show(undefined);
      edit({});
      setConfirm('');
    } catch (e) {
      report((e as Error).message + ' Inspect existing records. No automatic resubmission.');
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
          <h3>Read-only inspection</h3>
          {d.canCheck ? (
            <button disabled={busy} onClick={() => submit({ action: 'check', key: keyId })}>
              Request check
            </button>
          ) : (
            <p>
              Check unavailable. A verified checker, current target and separate permission are
              required.
            </p>
          )}
          <h3>Reconcile slot</h3>
          <p>
            {slot?.state ?? 'Unavailable'} · Sequence {slot?.sequence ?? '—'} · Last accepted{' '}
            {slot?.last?.sequence ?? '—'} · {time(slot?.last?.acceptedAt)} · {slot?.last?.workflow}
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
              Request reconciliation
            </button>
          )}
          <h3>New individual run</h3>
          {d.choices ? (
            <div className="ia-line">
              {Object.entries(d.choices).map(([k, list]) => (
                <label key={k}>
                  {k}{' '}
                  <select
                    value={values[k] ?? ''}
                    onChange={(e) => edit({ ...values, [k]: e.target.value })}
                  >
                    <option value="">Choose…</option>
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
                Submit run
              </button>
            </div>
          ) : (
            <p>Unavailable for this target or identity.</p>
          )}
          <RetryPanel
            retry={d.retry}
            attempt={d.attempt}
            submit={submit}
            busy={busy}
            record={tracked.data}
          />
          {tracked.error && <p role="alert">Retry outcome unconfirmed. {tracked.error}</p>}
        </>
      )}
      {tab === 'Governance' && (
        <>
          {!d.managed ? (
            <p>No eligible managed review. Native suspension cannot be resumed here.</p>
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
                  report((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Open authorized plan
            </button>
          )}
          {review &&
            (!d.managed || review.snapshot !== d.snapshot ? (
              <p role="alert">Snapshot changed. Review the current plan again.</p>
            ) : (
              <>
                <p>
                  Workflow {review.workflow} · Gate {review.gate} · Expires {time(review.expires)}
                </p>
                <p>
                  {review.verified
                    ? 'Report digest verified'
                    : 'Independent report digest unavailable'}
                </p>
                <pre>{review.content}</pre>
                <p>
                  Plan ID <code>{review.planID}</code>
                </p>
                {d.canDecide && (
                  <div className="ia-review">
                    <label>
                      Confirm the reviewed plan ID{' '}
                      <input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                    </label>
                    {review.required.map((k) => (
                      <label key={k}>
                        {k === 'chg' ? 'Change ticket (CHG)' : k}{' '}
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
                          {decision}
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
  const { row, call, tab, tick } = props,
    base = key(row) + '/';
  const { data: d, error } = useRead<Detail>(call, base + 'status', tick);
  if (!d) return <p>{error ?? 'Loading stack…'}</p>;
  const r = d.row,
    a = d.attempt;
  return (
    <section className="ia-card">
      {!d.runtime && (
        <p role="alert">
          Controller version or deployment could not be verified. Actions unavailable.
        </p>
      )}
      {tab === 'Overview' && (
        <>
          <h3>Stack details</h3>
          {d.capabilities ? (
            <p>
              {d.capabilities.engine === 'tekton' ? 'Tekton' : 'Argo'} · {d.capabilities.claim} ·
              Retry {d.capabilities.retry ? 'supported' : 'unavailable'} · Review digest{' '}
              {d.capabilities.reviewDigest ? 'required' : 'optional'} · Check{' '}
              {d.capabilities.check ? 'supported' : 'unavailable'}
            </p>
          ) : (
            <p>Runner capabilities unverified. Actions unavailable.</p>
          )}
          <div className="ia-grid">
            {Object.entries({
              'Workflow alias': r.workflow,
              Generation: r.generation,
              Reconciliation: r.mode,
              Lifecycle: d.lifecycle,
              Drift: driftLabel(r),
              Condition: r.condition,
              Reason: r.reason,
              'Condition since': time(r.since),
              'Last check': time(r.lastCheck),
              'Last success': time(r.lastSuccess),
              Policy: r.policy,
              Approval: r.approval,
              Workflow: r.workflowName,
              'Stack UID': r.uid,
            }).map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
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
                      {key === 'outputs' ? 'Public outputs' : 'Execution metadata'} · {p.state}
                    </h4>
                    {key === 'executionData' && (
                      <small>For information only. This data cannot supply another stack.</small>
                    )}
                    {p.source && (
                      <p>
                        Generation {p.source.generation} · Sequence {p.source.sequence} ·{' '}
                        {time(p.source.observedAt)} · Workflow UID{' '}
                        <code>{p.source.workflowUID}</code>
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
                                ? 'Missing'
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
            <p>Source details unpublished.</p>
          )}
        </>
      )}
      {tab === 'Execution' && (
        <>
          <h3>Current attempt</h3>
          {a ? (
            <>
              <p>
                {a.name} · {a.trigger} · Sequence {a.sequence} / attempt {a.attempt} ·{' '}
                <Badge value={a.phase} />
              </p>
              <p>
                Scheduled {time(a.scheduled)} · Finished {time(a.finished)} · {a.result} {a.reason}
              </p>
              {a.closure && (
                <p>
                  Closure {a.closure}{' '}
                  {a.observationEnded && '· Observation ended ' + time(a.observationEnded)}
                </p>
              )}
              {a.uid && <Steps key={a.uid} {...{ base, call, tick }} uid={a.uid} />}
            </>
          ) : (
            <p>No authorized execution record.</p>
          )}
        </>
      )}
      {tab === 'History' &&
        (d.history ? <History {...{ base, call, tick }} /> : 'History unavailable.')}
      {tab === 'Governance' && (
        <>
          <Governance row={r} managed={d.managed} />
          {d.policyReport && <Rules {...{ base, call, tick }} />}
          <p>
            Current grant {a?.grant ? 'observed' : 'unconfirmed'} · Claim{' '}
            {a?.claim ? 'observed' : 'unconfirmed'}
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
  return (
    <div className="ia-governance">
      {r.controls && (
        <div>
          <h3>Execution controls</h3>
          <dl>
            {Object.entries(r.controls).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div>
        <h3>Human review</h3>
        <Badge value={r.approval} />
        <p>
          {managed
            ? 'Managed manual gate'
            : r.approval === 'Pending'
              ? 'Approval pending · Origin unverified'
              : 'No eligible review for this identity'}
        </p>
        {r.deadline && <small>Deadline {time(r.deadline)}</small>}
      </div>
      <div>
        <h3>Policy evaluation</h3>
        <Badge value={r.policy} />
        <p>
          {r.policy === 'Unknown'
            ? 'No verified decision for this attempt. A manual gate may still apply.'
            : r.policy === 'RequireApproval'
              ? 'Policy recommends human review.'
              : r.policy === 'Deny'
                ? 'Policy denied this attempt.'
                : 'Policy permits automatic execution.'}{' '}
          {r.policy !== 'Unknown' && r.policyReason}
        </p>
      </div>
    </div>
  );
}
type EvidenceProps = { call: Call; base: string; tick: number };
function Rules({ call, base, tick }: EvidenceProps) {
  const { data } = useRead<{ rules?: { id: string; severity: string }[] }>(
    call,
    base + 'policy',
    tick,
  );
  if (!data?.rules?.length) return <p>No verified rule details.</p>;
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
      <h3>GitOps provenance</h3>
      {error ? (
        <p>Origin unverified</p>
      ) : !data ? (
        <p>Checking evidence…</p>
      ) : (
        <>
          <div className="ia-line">
            {data.lifecycle ? (
              <>
                <strong>{data.lifecycle.id}</strong>
                <VersionBadges status={data.lifecycle} />
              </>
            ) : (
              <small>Catalog version unverified</small>
            )}
          </div>
          <p className="ia-line">
            {data.proposal ? (
              <a href={data.proposal}>Originating PR / MR</a>
            ) : (
              <small>Proposal unverified</small>
            )}
            {data.task && <a href={data.task}>Scaffolder task</a>}
            {data.commit && <a href={data.commit}>Git commit {data.revision?.slice(0, 12)}</a>}
            {data.application ? (
              <a href={data.application}>Observed sync</a>
            ) : (
              <small>Sync unverified</small>
            )}
            {data.workflow && <a href={data.workflow}>Executor workflow</a>}
          </p>
        </>
      )}
    </section>
  );
}
