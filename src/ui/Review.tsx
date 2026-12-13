import React, { useEffect, useRef, useState } from 'react';
import type { ApplyRecord, IssueState, PlanRecord } from '../service/contracts';
import type { PlannerService } from '../service/planner';
import type { Client } from './client';
import { Icon } from './Icon';
import { IssueLink, Schedule } from './Schedule';
import { booking, preference, plural, outageSummary } from './presentation';

export type Review = Awaited<ReturnType<PlannerService['preview']>>;
export function ReviewDialog({
  closePreview,
  review,
  local,
  confirmed,
  onConfirm,
  busy,
  onClose,
  onApply,
  error,
}: {
  closePreview?: () => void;
  review: Review;
  local: boolean;
  confirmed: boolean;
  onConfirm: (v: boolean) => void;
  busy: boolean;
  onClose: () => void;
  onApply: () => void;
  error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { plan, existing, stale, expired } = review;
  const { snapshot: s, result: r } = plan;
  const blocked = stale || expired || existing?.status === 'complete';
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="review-dialog"
      aria-labelledby="review-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="section-head">
        <div>
          <h2 id="review-title">Review {plural(r.changes.length, 'change')}</h2>
          <p>
            {preference(r.objective)} · {s.projectKey} · {s.timezone}
          </p>
        </div>
        <button className="icon-button" aria-label="Close review" disabled={busy} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="dialog-body">
        {blocked && (
          <div className="notice error" role="alert">
            {existing?.status === 'complete'
              ? 'This plan was already applied.'
              : stale
                ? 'Source data changed. Reload the lab and calculate again.'
                : 'This proposal has expired. Calculate again before applying.'}
          </div>
        )}
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        {existing && existing.status !== 'complete' && (
          <p>Resuming an incomplete update. Verified changes are rechecked before continuing.</p>
        )}
        <div className="calendar-change">
          <i className="hatch" />
          <div>
            <strong>
              {plan.scenario.outages.length ? 'Save downtime to the lab calendar' : 'Lab calendar'}
            </strong>
            <p>{outageSummary(s, plan.scenario)}</p>
          </div>
        </div>
        {r.changes.length > 0 && (
          <div className="compare-table">
            <div className="compare-header">
              <span>Test</span>
              <span>Before</span>
              <span>After</span>
            </div>
            {r.changes.map((c) => {
              const j = s.jobs.find((j) => j.id === c.jobId)!;
              const original = booking(s, c.before),
                next = booking(s, c.after);
              return (
                <div key={c.jobId} className="compare-row">
                  <div>
                    <strong className="code">{j.issueKey}</strong>
                    <small>{j.duration} min</small>
                  </div>
                  <div>
                    {original.map((v, i) => (
                      <span key={i}>{v}</span>
                    ))}
                  </div>
                  <div>
                    {next.map((v, i) =>
                      v === original[i] ? <span key={i}>{v}</span> : <strong key={i}>{v}</strong>,
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="effect">
          {closePreview
            ? 'This is a temporary example. Exit the preview to set up a lab with Jira issues.'
            : local
              ? 'These changes stay in this browser’s sandbox.'
              : 'Updates each listed issue’s Test schedule property in Jira. Assignees, due dates and status stay unchanged. Writes are sequential. Check the result before dispatch.'}
        </p>
        {!closePreview && (
          <label className="confirmation">
            <input
              type="checkbox"
              disabled={busy || blocked}
              checked={confirmed}
              onChange={(e) => onConfirm(e.target.checked)}
            />
            I reviewed these assignments and approve the plan and its downtime.
          </label>
        )}
      </div>
      <div className="dialog-footer">
        <button className="button secondary" onClick={onClose} disabled={busy}>
          Back to plan
        </button>
        {closePreview ? (
          <button className="button primary" onClick={closePreview}>
            Exit preview
          </button>
        ) : (
          <button className="button primary" disabled={!confirmed || busy || blocked} onClick={onApply}>
            {busy ? 'Applying…' : local ? 'Apply to sandbox' : 'Apply to Jira'}
            <Icon name="arrow" size={16} />
          </button>
        )}
      </div>
    </dialog>
  );
}

export function ApplyDetails({
  record,
  client,
  historical = false,
}: {
  record: ApplyRecord;
  client: Client;
  historical?: boolean;
}) {
  const complete = record.status === 'complete';
  const verified = record.operations.filter((op) => op.status === 'verified').length;
  return (
    <section className={'receipt' + (complete ? '' : ' unfinished')}>
      <div className="section-head">
        <Icon name={complete ? 'check' : 'alert'} size={20} />
        <div>
          <h2>{complete ? 'Applied & verified' : 'Application needs attention'}</h2>
          <p>
            {verified} of {record.operations.length} writes confirmed ·{' '}
            {client.mode === 'local' ? 'Sandbox' : 'Jira issue properties'} ·{' '}
            {new Date(record.updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        </div>
      </div>
      {!complete && (
        <p className="notice error">
          Do not dispatch from an unfinished plan. Inspect the results and retry in Activity.
        </p>
      )}
      {record.operations.map((op) => (
        <div className="operation-row" key={op.jobId}>
          <IssueLink client={client} issueKey={op.issueKey} />
          <span>{op.message}</span>
          <span className="operation-status">
            <Icon
              name={op.status === 'verified' ? 'check' : op.status === 'failed' ? 'alert' : 'clock'}
              size={15}
            />
            {op.status}
          </span>
        </div>
      ))}
      {complete && !historical && (
        <p className="calendar-saved">
          The lab calendar is up to date.
          {client.mode === 'forge' && verified > 0
            ? ' Open a linked issue to see its Test schedule panel.'
            : ''}
        </p>
      )}
      <details className="proof">
        <summary>Verification details</summary>
        <p className="code">Plan {record.planId}</p>
        {record.operations
          .filter((op) => op.verifiedState?.schedule)
          .map((op) => {
            const p = op.verifiedState!.schedule!;
            return (
              <p key={op.jobId}>
                {op.issueKey} · {p.assignment.equipmentId} ·{' '}
                {new Intl.DateTimeFormat('en-GB', {
                  timeZone: p.timezone,
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(Date.parse(p.startsAt) + p.assignment.start * 60000))}{' '}
                · {p.timezone} · {p.assignment.operatorId}
              </p>
            );
          })}
      </details>
      {historical && complete && Date.now() - Date.parse(record.startedAt) < 24 * 3600_000 && (
        <AppliedSchedule client={client} record={record} />
      )}
    </section>
  );
}

// An applied plan stays in the existing short-lived plan store. Never rebuild
// it from today's issue properties or load it into the editable planner.
function AppliedSchedule({ client, record }: { client: Client; record: ApplyRecord }) {
  const [plan, setPlan] = useState<PlanRecord>();
  const [selectedJob, setSelectedJob] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  async function toggle() {
    setSelectedJob(undefined);
    if (plan) {
      setPlan(undefined);
      return;
    }
    setLoading(true);
    setUnavailable(false);
    try {
      // getPlan rechecks identity and every original issue on each opening.
      const saved = await client.call<PlanRecord>('getPlan', { id: record.planId });
      if (
        saved.id !== record.planId ||
        saved.projectKey !== record.projectKey ||
        saved.actorId !== record.actorId ||
        !saved.result.validation?.valid ||
        Date.now() - Date.parse(saved.createdAt) >= 24 * 3600_000
      ) {
        setUnavailable(true);
      } else setPlan(saved);
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="history-replay">
      <button
        type="button"
        className="text-button"
        onClick={() => void toggle()}
        aria-expanded={!!plan}
        disabled={loading}
      >
        {loading ? 'Checking access…' : plan ? 'Hide applied plan' : 'View applied plan'}
      </button>
      {unavailable && (
        <p role="alert">
          The original schedule is unavailable. It expires 24 hours after calculation and requires access to
          every original issue.
        </p>
      )}
      {plan && (
        <section aria-label="Applied plan snapshot">
          <h3>Applied plan · Read-only</h3>
          <p>{outageSummary(plan.snapshot, plan.scenario)} · As recorded at approval</p>
          <Schedule
            s={plan.snapshot}
            sc={plan.scenario}
            result={plan.result}
            client={client}
            selectedJob={selectedJob}
            onInspect={setSelectedJob}
            busy={false}
          />
        </section>
      )}
    </div>
  );
}

export function IssuePanel({ busy, error, issue }: { busy: string; error: string; issue?: IssueState }) {
  const p = issue?.schedule;
  const time = (minute: number) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: p!.timezone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(Date.parse(p!.startsAt) + minute * 60000));
  return (
    <main className="issue-panel">
      <div className="brand">
        <img src="./mark.svg" alt="" />
        BenchRescue
      </div>
      {error ? (
        <div role="alert" className="notice error">
          {error}
        </div>
      ) : busy ? (
        <p>{busy}…</p>
      ) : p ? (
        <>
          <h2>Verified test assignment</h2>
          <p className="issue-time">
            {time(p.assignment.start)} – {time(p.assignment.start + p.duration)}
            <small>
              {p.timezone} · {p.duration} min
            </small>
          </p>
          <dl>
            <dt>Equipment</dt>
            <dd>{p.assignment.equipmentId}</dd>
            <dt>Operator</dt>
            <dd>{p.assignment.operatorId}</dd>
          </dl>
          <details className="proof">
            <summary>Jira property</summary>
            <p className="code">benchrescue.schedule.v1</p>
            <p>Plan {p.planId}</p>
            <p>Applied {new Date(p.appliedAt).toLocaleString('en-GB')}</p>
          </details>
        </>
      ) : (
        <p>This issue has no applied schedule yet. Open BenchRescue in Jira Apps to review a plan.</p>
      )}
    </main>
  );
}
