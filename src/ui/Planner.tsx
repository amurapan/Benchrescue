import React, { useState } from 'react';
import { type Snapshot, type Scenario, type SolveResult, timeLabel, emptyScenario } from '../core/model';
import { alternativeChecks, explainMove, exposure, keyFor, equipmentName, personName } from '../core/explain';
import type { MoveScope } from '../core/scope';
import { outageImpact } from '../core/solver';
import { isSolution, preference, statusLabel, plural, outageSummary, titleFor, range } from './presentation';
import type { PlanRecord, ApplyRecord } from '../service/contracts';
import { Schedule, TestList, IssueLink, Lock } from './Schedule';
import { ApplyDetails } from './Review';
import type { Client } from './client';
import { Icon } from './Icon';

export function OutageEditor({
  s,
  sc,
  busy,
  onChange,
  onCalculate,
}: {
  s: Snapshot;
  sc: Scenario;
  busy: boolean;
  onChange: (v: Scenario) => void;
  onCalculate: () => void;
}) {
  const options = [
    ...new Set([
      ...Array.from(
        { length: Math.floor(s.horizonMinutes / s.slotMinutes) + 1 },
        (_, i) => i * s.slotMinutes,
      ),
      s.horizonMinutes,
      ...sc.outages.flatMap((o) => [o.start, o.end]),
    ]),
  ].sort((a, b) => a - b);
  const change = (i: number, patch: Partial<Scenario['outages'][number]>) =>
    onChange({ ...sc, outages: sc.outages.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  const add = () => {
    const equipment =
      s.equipment.find((e) => !sc.outages.some((o) => o.equipmentId === e.id)) ?? s.equipment[0];
    const start = equipment.availability[0]?.start ?? 0;
    onChange({
      ...sc,
      outages: [
        ...sc.outages,
        { equipmentId: equipment.id, start, end: Math.min(start + 180, s.horizonMinutes) },
      ],
    });
  };
  const addButton = (
    <button
      className={sc.outages.length ? 'subtle add-outage' : 'button secondary'}
      aria-label="Add equipment outage"
      disabled={busy || sc.outages.length >= 20}
      onClick={add}
    >
      <Icon name="plus" size={16} />
      {sc.outages.length ? 'Add outage' : 'Add equipment outage'}
    </button>
  );
  return (
    <div className="incident">
      <div className="outage-group">
        {sc.outages.map((o, i) => (
          <div className="outage-fields" key={i}>
            <label>
              Equipment offline
              <select
                aria-label={'Outage ' + (i + 1) + ' equipment'}
                disabled={busy}
                value={o.equipmentId}
                onChange={(e) => change(i, { equipmentId: e.target.value })}
              >
                {s.equipment.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              From
              <select
                aria-label={'Outage ' + (i + 1) + ' start'}
                disabled={busy}
                value={o.start}
                onChange={(e) => {
                  const start = +e.target.value;
                  change(i, {
                    start,
                    end: o.end > start ? o.end : Math.min(s.horizonMinutes, start + o.end - o.start),
                  });
                }}
              >
                {options
                  .filter((m) => m < s.horizonMinutes)
                  .map((m) => (
                    <option key={m} value={m}>
                      {timeLabel(s, m, true)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Back online
              <select
                aria-label={'Outage ' + (i + 1) + ' end'}
                disabled={busy}
                value={o.end}
                onChange={(e) => change(i, { end: +e.target.value })}
              >
                {options
                  .filter((m) => m > o.start)
                  .map((m) => (
                    <option key={m} value={m}>
                      {timeLabel(s, m, true)}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="icon-button"
              aria-label={'Remove outage ' + (i + 1)}
              disabled={busy}
              onClick={() => onChange({ ...sc, outages: sc.outages.filter((_, k) => k !== i) })}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
        {!sc.outages.length && (
          <span className="muted">No new outage. Check the current schedule or add downtime.</span>
        )}
      </div>
      <div className="incident-actions">
        {addButton}
        <button className="button primary calculate" disabled={busy} onClick={onCalculate}>
          Find recovery options
          <Icon name="arrow" size={17} />
        </button>
      </div>
    </div>
  );
}

function MoveScopePicker({
  scope,
  onScopeChange,
  scopeLocks,
  busy,
  s,
}: Pick<PlannerProps, 'scope' | 'onScopeChange' | 'scopeLocks' | 'busy' | 's'>) {
  if (!onScopeChange) return null;
  return (
    <div className="move-scope">
      <label>
        Which tests may move?
        <select value={scope} disabled={busy} onChange={(e) => onScopeChange(e.target.value as MoveScope)}>
          <option value="all">All unlocked tests</option>
          <option value="direct">Blocked tests only</option>
          <option value="chain">Blocked tests and dependents</option>
        </select>
      </label>
      <div aria-live="polite">
        {scope === 'all'
          ? 'Tests may change time, equipment or operator. Check whether fewer can move.'
          : scopeLocks.length
            ? 'Held in this run · ' + scopeLocks.map((id) => keyFor(s, id)).join(', ')
            : 'No other bookings are held by this restriction.'}
        {scope !== 'all' && <p>Manual locks stay in place. Change the selector to lift this restriction.</p>}
      </div>
    </div>
  );
}

function Exposure({
  scopePicker,
  s,
  sc,
  busy,
  onLock,
  client,
}: {
  scopePicker?: React.ReactNode;
  s: Snapshot;
  sc: Scenario;
  busy: boolean;
  onLock: (id: string) => void;
  client: Client;
}) {
  const { direct, downstream, baselineValidation } = outageImpact(s, sc);
  const blocked = s.jobs.filter((j) => direct.includes(j.id));
  const other = baselineValidation.findings.filter(
    (f) => f.code !== 'EQUIPMENT_OUTAGE' || !f.jobIds.some((id) => direct.includes(id)),
  );
  const [inspect, setInspect] = useState(false);
  if (!blocked.length && !other.length)
    return (
      <div className="quiet-result">
        <Icon name="check" size={17} />
        {sc.outages.length ? 'No test overlaps this outage.' : 'Current bookings pass the constraint checks.'}
      </div>
    );
  return (
    <section className="impact" aria-label="Outage impact">
      {blocked.map((j) => (
        <div className="impact-row" key={j.id}>
          <span className="conflict-symbol">
            <Icon name="alert" size={19} />
          </span>
          <div>
            <div className="inline">
              <IssueLink client={client} issueKey={j.issueKey} />
              <strong>{titleFor(j)}</strong>
              <span className="due">
                {j.deadlineType === 'hard' ? 'Must finish by ' : 'Target finish '}
                {timeLabel(s, j.deadline, j.deadline >= 1440)}
              </span>
            </div>
            <p>
              {range(s, j.baseline.start, j.baseline.start + j.duration)} overlaps the outage.
              {s.jobs.some((x) => x.dependencies.includes(j.id)) &&
                ' ' +
                  s.jobs
                    .filter((x) => x.dependencies.includes(j.id))
                    .map((x) => x.issueKey)
                    .join(', ') +
                  ' depends on this test.'}
            </p>
          </div>
          <Lock j={j} sc={sc} busy={busy} onLock={onLock} />
        </div>
      ))}
      {other.length > 0 && (
        <div className="baseline-findings">
          {other.map((f, i) => (
            <p key={i}>
              {f.jobIds.map((id) => keyFor(s, id)).join(', ')} · {f.message}
            </p>
          ))}
        </div>
      )}
      {blocked.length > 0 && (
        <>
          <button className="text-button why" aria-expanded={inspect} onClick={() => setInspect(!inspect)}>
            <Icon name={inspect ? 'close' : 'plus'} size={15} />
            Can I just switch equipment?
          </button>
          {inspect && (
            <div className="swap-check">
              <p>Checking the original start, operator and all other bookings.</p>
              {blocked.map((j) => (
                <React.Fragment key={j.id}>
                  {j.equipmentIds.filter((id) => id !== j.baseline.equipmentId).length === 0 && (
                    <p>{j.issueKey} has no other qualified equipment.</p>
                  )}
                  {alternativeChecks(s, sc, j).map((c) => (
                    <div key={c.equipmentId} className="swap">
                      <b>
                        {j.issueKey} → {equipmentName(s, c.equipmentId)}
                      </b>
                      {c.findings.length ? (
                        <span>{c.explanations.join(' ')}</span>
                      ) : (
                        <span>No conflict for this test. Check the whole schedule before applying.</span>
                      )}
                    </div>
                  ))}
                </React.Fragment>
              ))}
              {downstream.length > 0 && (
                <p>
                  Depends on blocked work, directly or in sequence ·{' '}
                  {downstream.map((id) => keyFor(s, id)).join(', ')}
                </p>
              )}
            </div>
          )}
          {scopePicker}
        </>
      )}
    </section>
  );
}

function Results({
  plans,
  selected,
  choose,
  s,
  sc,
  onReview,
  busy,
}: {
  plans: PlanRecord[];
  selected: number;
  choose: (i: number) => void;
  s: Snapshot;
  sc: Scenario;
  onReview: () => void;
  busy: boolean;
}) {
  const r = plans[selected].result;
  const m = r.metrics;
  const hard = s.jobs.filter((j) => j.deadlineType === 'hard').length;
  const targeting = s.jobs.length - hard;
  return (
    <section className="results" aria-label="Recovery options">
      <div className="plan-choices" role="group" aria-label="Choose a plan">
        {plans.map(({ result: x, id }, i) => (
          <button
            key={id}
            className="choice"
            disabled={busy}
            aria-pressed={i === selected}
            onClick={() => choose(i)}
          >
            <span className="choice-title">
              <i />
              {preference(x.objective)}
            </span>
            {x.metrics && (
              <span className="choice-values">
                <strong>{plural(x.metrics.changed, 'change')}</strong>
                <span>{x.metrics.waitingMinutes} min total wait</span>
                {targeting > 0 && <span>{x.metrics.lateMinutes} min late</span>}
              </span>
            )}
            <small className={x.status === 'OPTIMAL' ? '' : 'limited'}>{statusLabel[x.status]}</small>
          </button>
        ))}
      </div>
      {isSolution(r) && m ? (
        <div className="result-summary">
          <div>
            <strong>{hard ? plural(hard, 'required deadline') + ' met' : 'No required deadlines'}</strong>
            {' · ' + m.unchanged + ' of ' + s.jobs.length + ' unchanged'}
            {targeting > 0 && ' · ' + m.lateJobs + ' of ' + targeting + ' targets late'}
            <p>Independent validation passed</p>
          </div>
          <button className="button primary" onClick={onReview} disabled={busy}>
            Review changes
            <Icon name="arrow" size={18} />
          </button>
        </div>
      ) : (
        <div className="failure" role="status">
          <h2>{r.status === 'INFEASIBLE' ? 'What prevents a complete plan' : statusLabel[r.status]}</h2>
          {r.findings.map((f, i) => (
            <p key={i}>{f.message}</p>
          ))}
        </div>
      )}
    </section>
  );
}

function Changes({ s, sc, r, client }: { s: Snapshot; sc: Scenario; r: SolveResult; client: Client }) {
  const impact = exposure(s, sc, r);
  const intact = impact.dependentTests.filter((k) => !impact.changedAssignments?.includes(k));
  return (
    <section className="explanation">
      <h2>{r.changes.length ? 'Why these changes?' : 'All bookings can stay in place'}</h2>
      {r.changes.map((c) => {
        const j = s.jobs.find((x) => x.id === c.jobId)!;
        const eq = (a: typeof c.after) => equipmentName(s, a.equipmentId);
        const name = (a: typeof c.after) => personName(s, a.operatorId);
        const start = (a: typeof c.after) =>
          timeLabel(s, a.start, a.start >= 1440 || c.before.start >= 1440 || c.after.start >= 1440);
        const diff = [
          ...(c.fields.includes('equipmentId') ? [eq(c.before) + ' → ' + eq(c.after)] : []),
          ...(c.fields.includes('start') ? [start(c.before) + ' → ' + start(c.after)] : []),
          ...(c.fields.includes('operatorId') ? [name(c.before) + ' → ' + name(c.after)] : []),
        ];
        return (
          <div className="why-row" key={j.id}>
            <IssueLink client={client} issueKey={j.issueKey} />
            <div>
              <b>{diff.join(' · ')}</b>
              <p>{explainMove(s, sc, r, j.id)?.text}</p>
            </div>
            <span>
              {j.deadlineType === 'hard' ? 'Due ' : 'Target '}
              {timeLabel(s, j.deadline, j.deadline >= 1440)}
            </span>
          </div>
        );
      })}
      {intact.length > 0 && (
        <p className="preserved">
          {intact.join(', ')} {intact.length > 1 ? 'depend' : 'depends'} on affected work and{' '}
          {intact.length > 1 ? 'keep' : 'keeps'} the original booking.
        </p>
      )}
    </section>
  );
}
function ExportPlan({ plan }: { plan: PlanRecord }) {
  const data = {
    id: plan.id,
    projectKey: plan.projectKey,
    createdAt: plan.createdAt,
    expiresAt: plan.expiresAt,
    scenario: plan.scenario,
    result: plan.result,
    impact: exposure(plan.snapshot, plan.scenario, plan.result),
  };
  return (
    <button
      className="text-button"
      onClick={() => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        a.download = 'benchrescue-' + plan.id + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }}
    >
      <Icon name="download" size={15} />
      Export calculation
    </button>
  );
}

interface PlannerProps {
  preview?: boolean;
  scope: MoveScope;
  scopeLocks: string[];
  onScopeChange?: (scope: MoveScope) => void;
  s: Snapshot;
  sc: Scenario;
  plans: PlanRecord[];
  selected: number;
  client: Client;
  busy: boolean;
  applied?: ApplyRecord;
  onChange: (next: Scenario) => void;
  onCalculate: () => void;
  onReview: (plan: PlanRecord) => void;
  onSelect: (i: number) => void;
  onImport: (id: string) => Promise<void>;
  onReload: () => void;
}

export function Planner({
  scope,
  scopeLocks,
  onScopeChange,
  preview,
  s,
  sc,
  plans,
  selected,
  client,
  busy,
  applied,
  onChange,
  onCalculate,
  onReview,
  onSelect,
  onImport,
  onReload,
}: PlannerProps) {
  const [selectedJob, setJob] = useState<string>();
  const [importing, setImporting] = useState(false);
  const [id, setId] = useState('');
  const active = plans[selected];
  const done = applied?.status === 'complete';
  const valid = !!active && isSolution(active.result);
  const onLock = (id: string) =>
    onChange({
      ...sc,
      frozenJobIds: sc.frozenJobIds.includes(id)
        ? sc.frozenJobIds.filter((i) => i !== id)
        : [...sc.frozenJobIds, id],
    });
  const scopePicker = <MoveScopePicker {...{ scope, scopeLocks, onScopeChange, busy, s }} />;
  const props = {
    scopeLocks,
    s,
    sc,
    client,
    busy,
    onLock,
    selectedJob,
    onInspect: setJob,
    result: valid ? active.result : undefined,
  };
  const hasProposal = plans.length === 1;
  const activeStatus = active?.result.status;
  const heading = done
    ? 'Updated schedule'
    : active
      ? hasProposal
        ? 'Review proposal'
        : !plans.some((p) => isSolution(p.result))
          ? 'No plan found'
          : 'Compare plans'
      : 'Outage planner';
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{heading}</h1>
          <p>{active ? outageSummary(s, sc) : s.title + ' · ' + plural(s.jobs.length, 'test')}</p>
        </div>
        <div className="heading-actions">
          {active ? (
            <button className="button secondary" disabled={busy} onClick={() => onChange(sc)}>
              Edit outage
            </button>
          ) : done ? (
            <button className="button primary" disabled={busy} onClick={() => onChange(emptyScenario())}>
              Plan another outage
              <Icon name="plus" size={16} />
            </button>
          ) : (
            <button
              className="subtle"
              disabled={busy}
              aria-label="Reload lab"
              title="Reload lab"
              onClick={onReload}
            >
              <Icon name="refresh" size={16} />
            </button>
          )}
          {!preview && (
            <button
              className="subtle"
              aria-expanded={importing}
              disabled={busy}
              onClick={() => setImporting(!importing)}
            >
              {importing ? 'Cancel import' : 'Open proposal'}
              <Icon name="arrow" size={15} />
            </button>
          )}
        </div>
      </div>
      {importing && (
        <form
          className="proposal"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && id.trim()) void onImport(id.trim());
          }}
        >
          <label>
            Proposal ID from Rovo or MCP
            <input
              autoFocus
              placeholder="Paste proposal ID"
              value={id}
              onChange={(e) => setId(e.target.value)}
              disabled={busy}
            />
          </label>
          <button className="button secondary" disabled={busy || !id.trim()}>
            Load proposal
          </button>
        </form>
      )}
      {applied && <ApplyDetails record={applied} client={client} />}
      {!applied && !active && <OutageEditor {...{ s, sc, busy, onChange, onCalculate }} />}
      {!applied && active && (
        <>
          {hasProposal && (
            <p className="muted proposal-id">
              Saved proposal <span className="code">{active.id}</span>
            </p>
          )}
          <Results
            plans={plans}
            selected={selected}
            s={s}
            sc={sc}
            choose={(i) => {
              setJob(undefined);
              onSelect(i);
            }}
            onReview={() => onReview(active)}
            busy={busy}
          />
        </>
      )}
      {!applied && !valid && (
        <Exposure {...{ s, sc, client, busy, onLock }} scopePicker={scope === 'all' ? scopePicker : null} />
      )}
      {!applied && scope !== 'all' && scopePicker}
      {active && !applied && activeStatus === 'TIMEOUT' && (
        <button className="text-button" onClick={onCalculate} disabled={busy}>
          Retry calculation
        </button>
      )}
      <Schedule {...props} key={(active?.id ?? 'base') + Math.floor((sc.outages[0]?.start ?? 0) / 1440)} />
      {valid && !applied && <Changes s={s} sc={sc} r={active.result} client={client} />}
      <TestList {...props} />
      {active && !applied && (
        <details className="more method">
          <summary>How this plan was checked</summary>
          <p>
            Every test needs an available, qualified operator and bench. Prerequisites, locks, downtime,
            calibration and required deadlines are checked again independently.
          </p>
          <p>
            Both preferences first minimize total target lateness. Least disruption favors fewer changed
            bookings, then smaller shifts. Earlier completion favors a lower sum of finish times. Wait is the
            sum of minutes from release to start for each test. It does not measure staff time.
          </p>
          <p>
            {statusLabel[active.result.status]} · {s.slotMinutes}-minute grid · {s.horizonMinutes} min horizon
            · {active.result.stats.nodes.toLocaleString('en')} search nodes.
          </p>
          <p>{active.result.model.note}</p>
          {sc.frozenJobIds.length > 0 && (
            <p>Scenario locks · {sc.frozenJobIds.map((id) => keyFor(s, id)).join(', ')}</p>
          )}
          <ExportPlan plan={active} />
        </details>
      )}
    </>
  );
}
