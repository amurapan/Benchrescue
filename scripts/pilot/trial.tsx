/** Voluntary, local usability exercise. Never part of the deployed Forge UI. */
import React, { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Planner } from '../../src/ui/Planner';
import { createClient, type Client } from '../../src/ui/client';
import { sampleOutage, sampleSnapshot } from '../../src/fixtures/sample';
import {
  type Scenario,
  type Assignment,
  type Snapshot,
  sameAssignment,
  timeLabel,
} from '../../src/core/model';
import { validatePlan } from '../../src/core/validate';
import { booking, outageSummary, isSolution } from '../../src/ui/presentation';
import { keyFor } from '../../src/core/explain';
import type { PlanRecord } from '../../src/service/contracts';
import '../../src/ui/styles.css';
import './trial.css';

const lab = sampleSnapshot();
const original = lab.jobs.map((j) => j.baseline);
const profiles = {
  lab: 'Lab or test scheduling',
  adjacent: 'Scheduling in a related field',
  general: 'New to scheduling',
  rehearsal: 'Rehearsal · exclude this run',
};
type Role = keyof typeof profiles;
const trials = {
  T: sampleOutage(),
  E: { ...sampleOutage(), outages: [{ equipmentId: 'electrical', start: 60, end: 120 }] },
};
type Task = keyof typeof trials;
type Method = 'manual' | 'planner';
const groups: Record<string, [Task, Method][]> = {
  A: [
    ['T', 'manual'],
    ['E', 'planner'],
  ],
  B: [
    ['E', 'planner'],
    ['T', 'manual'],
  ],
  C: [
    ['E', 'manual'],
    ['T', 'planner'],
  ],
  D: [
    ['T', 'planner'],
    ['E', 'manual'],
  ],
};
const label = (m: Method) => (m === 'manual' ? 'Manual worksheet' : 'BenchRescue planner');
type Result = {
  task: Task;
  method: Method;
  seconds: number;
  decision: 'plan' | 'unsure' | 'impossible';
  correct: boolean;
  changes: number | null;
  findings: string[];
  touched: boolean;
  assignments: Assignment[];
  hidden: boolean;
};
const goTop = () => {
  window.scrollTo(0, 0);
  requestAnimationFrame(() => document.querySelector<HTMLElement>('#stage')?.focus({ preventScroll: true }));
};
const dayTime = (m: number) => timeLabel(lab, m, true);
const marked = (a: Assignment[]) => a.filter((x, i) => !sameAssignment(x, original[i]));
function Bookings({
  modifiable = false,
  value = original,
  set,
}: {
  modifiable?: boolean;
  value?: Assignment[];
  set?: (a: Assignment[]) => void;
}) {
  const update = (i: number, patch: Partial<Assignment>) =>
    set?.(value.map((v, k) => (k === i ? { ...v, ...patch } : v)));
  return (
    <>
      <div className="pilot-scroll" role="region" aria-label="Eight bookings" tabIndex={0}>
        <table className="trial-table">
          <thead>
            <tr>
              <th>Test</th>
              <th>Duration</th>
              <th>Ready · Due</th>
              <th>After</th>
              <th>Equipment</th>
              <th>Start</th>
              <th>Operator</th>
            </tr>
          </thead>
          <tbody>
            {lab.jobs.map((j, i) => {
              const a = value[i],
                previous = original[i],
                name = j.issueKey + ' ';
              const starts = lab.equipment[0].availability
                .flatMap((w) =>
                  Array.from(
                    { length: Math.floor((w.end - w.start - j.duration) / lab.slotMinutes) + 1 },
                    (_, i) => w.start + i * lab.slotMinutes,
                  ),
                )
                .filter((m) => m >= j.release && m + j.duration <= j.deadline);
              return (
                <tr key={j.id}>
                  <th>
                    {j.issueKey}
                    <span>{j.summary}</span>
                  </th>
                  <td>{j.duration} min</td>
                  <td>
                    {dayTime(j.release)}
                    <span>{dayTime(j.deadline)}</span>
                  </td>
                  <td>{j.dependencies.map((k) => keyFor(lab, k)).join(', ') || '—'}</td>
                  {!modifiable ? (
                    <>
                      <td>
                        {booking(lab, a)[0]}
                        <span>{j.equipmentIds.length > 1 ? 'Either chamber' : 'Electrical only'}</span>
                      </td>
                      <td>{dayTime(a.start)}</td>
                      <td>{booking(lab, a)[2]}</td>
                    </>
                  ) : (
                    <>
                      <td>
                        <select
                          aria-label={name + 'equipment'}
                          value={a.equipmentId}
                          onChange={(e) => update(i, { equipmentId: e.target.value })}
                        >
                          {lab.equipment
                            .filter((r) => j.equipmentIds.includes(r.id))
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                        </select>
                        {previous.equipmentId !== a.equipmentId && (
                          <span>Was {booking(lab, previous)[0]}</span>
                        )}
                      </td>
                      <td>
                        <select
                          aria-label={name + 'start'}
                          value={a.start}
                          onChange={(e) => update(i, { start: +e.target.value })}
                        >
                          {starts.map((t) => (
                            <option key={t} value={t}>
                              {dayTime(t)}
                            </option>
                          ))}
                        </select>
                        {previous.start !== a.start && <span>Was {dayTime(previous.start)}</span>}
                      </td>
                      <td>
                        <select
                          aria-label={name + 'operator'}
                          value={a.operatorId}
                          onChange={(e) => update(i, { operatorId: e.target.value })}
                        >
                          {lab.operators.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        {previous.operatorId !== a.operatorId && <span>Was {booking(lab, previous)[2]}</span>}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Assisted({
  task,
  review,
  onEdited,
}: {
  task: Task;
  review: (a: Assignment[]) => void;
  onEdited: () => void;
}) {
  const [client, setClient] = useState<Client>();
  const [snap, setSnap] = useState<Snapshot>();
  const [sc, change] = useState(trials[task]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [selected, select] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, failed] = useState('');
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const c = await createClient(true);
        const result = await c.call<{ snapshot: Snapshot }>('load', { projectKey: 'BR' });
        if (alive) {
          setClient(c);
          setSnap(result.snapshot);
        }
      } catch {
        if (alive)
          failed('This browser could not load the exercise. Open the file in a current desktop browser.');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  function replace(next: Scenario) {
    change(next);
    setPlans([]);
    select(0);
    failed('');
    if (JSON.stringify(next.outages) !== JSON.stringify(trials[task].outages)) onEdited();
  }
  async function calculate() {
    if (!client || !snap || busy) return;
    setBusy(true);
    failed('');
    try {
      const one = (objective: Scenario['objective']) =>
        client.call<PlanRecord>('calculate', {
          projectKey: 'BR',
          scenario: { ...sc, objective },
          expectedVersion: snap.version,
        });
      const a = await one('least-disruption'),
        b = await one('earliest-finish');
      setPlans([a, b]);
      select(isSolution(a.result) || !isSolution(b.result) ? 0 : 1);
      document.getElementById('planner-area')?.scrollIntoView();
    } catch {
      failed('Could not calculate. Check the outage interval and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div id="planner-area">
      {error && <p role="alert">{error}</p>}
      {client && snap && (
        <Planner
          scope="all"
          scopeLocks={[]}
          preview
          s={snap}
          sc={sc}
          plans={plans}
          selected={selected}
          client={client}
          busy={busy}
          onChange={replace}
          onCalculate={() => void calculate()}
          onReview={(plan) =>
            review(original.map((a) => plan.result.assignments.find((x) => x.jobId === a.jobId)!))
          }
          onSelect={select}
          onReload={() => replace(trials[task])}
          onImport={async () => {}}
        />
      )}
    </div>
  );
}
function Trial({
  ordinal,
  task,
  method,
  finish,
}: {
  ordinal: number;
  task: Task;
  method: Method;
  finish: (r: Result) => void;
}) {
  const start = useRef(performance.now());
  const [manual, edit] = useState(original);
  const [plan, review] = useState<Assignment[]>();
  const [choice, ask] = useState<Result['decision']>();
  const warning = useRef(false),
    hidden = useRef(false);
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const mark = () => {
      if (document.hidden) hidden.current = true;
    };
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, []);
  useEffect(() => {
    if (choice && !modal.current?.open) modal.current?.showModal();
  }, [choice]);
  const show = (a: Assignment[]) => {
    review(a);
    ask('plan');
  };
  function record() {
    if (!choice) return;
    const seconds = Math.round((performance.now() - start.current) / 100) / 10;
    const check = choice === 'plan' && plan ? validatePlan(lab, trials[task], plan) : null;
    const result: Result = {
      task,
      method,
      seconds,
      decision: choice,
      correct: !!check?.valid,
      changes: check ? marked(plan!).length : null,
      findings: check?.findings.map((f) => f.code) ?? [],
      touched: warning.current,
      assignments: check ? plan! : [],
      hidden: hidden.current,
    };
    finish(result);
  }
  return (
    <>
      <div className="exercise-title">
        <div>
          <small>
            Task {ordinal} of 2 · {label(method)}
          </small>
          <h1>Offline equipment</h1>
          <strong>{outageSummary(lab, trials[task])}</strong>
          <p>
            Meet every deadline with the fewest changed bookings. A change of equipment, time, operator or any
            combination counts once for a given test.
          </p>
        </div>
      </div>
      <details className="reference">
        <summary>Original bookings and requirements</summary>
        <Brief />
        <Bookings />
      </details>
      {method === 'manual' ? (
        <section>
          <div className="trial-row">
            <div>
              <h2>Manual worksheet</h2>
              <p>Choose eligible resources and times. Check overlaps and prerequisites yourself.</p>
            </div>
            <button className="button primary" onClick={() => show(manual)}>
              Review changes
            </button>
          </div>
          <Bookings value={manual} set={edit} modifiable />
          <button className="button secondary" onClick={() => edit(original)}>
            Restore original bookings
          </button>
        </section>
      ) : (
        <Assisted
          task={task}
          review={show}
          onEdited={() => {
            warning.current = true;
          }}
        />
      )}
      <div className="trial-row finish">
        <p>Other answers</p>
        <button className="button secondary" onClick={() => ask('impossible')}>
          No plan is possible
        </button>
        <button className="button secondary" onClick={() => ask('unsure')}>
          I cannot decide
        </button>
      </div>
      {choice && (
        <dialog
          className="pilot-confirm"
          ref={modal}
          aria-labelledby="decision"
          onCancel={(e) => {
            e.preventDefault();
            ask(undefined);
          }}
        >
          <h2 id="decision">
            {choice === 'plan'
              ? 'Review your decision'
              : choice === 'unsure'
                ? 'Leave this task unresolved?'
                : 'Report that no schedule works?'}
          </h2>
          <p>{outageSummary(lab, trials[task])}</p>
          {choice === 'plan' && plan && (
            <>
              {!marked(plan).length && <p>Keep every booking unchanged.</p>}
              {marked(plan).map((a) => (
                <div key={a.jobId}>
                  <b>{keyFor(lab, a.jobId)}</b>
                  <p>
                    From{' '}
                    {booking(
                      lab,
                      original.find((x) => x.jobId === a.jobId)!,
                    ).join(' · ')}
                  </p>
                  <p>To {booking(lab, a).join(' · ')}</p>
                </div>
              ))}
            </>
          )}
          <p>
            Record this answer in memory. No issue or real booking is changed. You cannot edit it after
            continuing.
          </p>
          <div className="trial-row">
            <button className="button secondary" onClick={() => ask(undefined)}>
              Go back
            </button>
            <button className="button primary" onClick={record}>
              Record decision
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
function Brief() {
  return (
    <p className="brief">
      Both operators can run any test. A thermal test can use either thermal chamber. Electrical tests need
      the electrical bench. Every test occupies one device and one operator throughout. They cannot be
      double-booked. Finish all prerequisites before starting a dependent test. Work runs 09:00–17:00 local
      time on both days in half-hour steps. Tests cannot be split. Start at or after readiness, finish by the
      deadline.
    </p>
  );
}
function Results({
  results,
  group,
  role,
  seen,
}: {
  results: Result[];
  group: string;
  role: Role;
  seen: string;
}) {
  const save = () => {
    const data = { protocol: 'benchrescue-worksheet-v1', group, role, seen, results };
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = href;
    a.download = 'BenchRescue-trial-' + group + '-' + crypto.randomUUID().slice(0, 8) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <article className="start-trial">
      <small>Exercise complete · Group {group}</small>
      <h1>Two decisions</h1>
      <p>
        {role === 'rehearsal'
          ? 'Rehearsal only. This run must be excluded from participant results.'
          : 'Only you can see these answers. Download a copy if you choose to share them.'}
      </p>
      {results.map((r) => (
        <section key={r.task} className="trial-outcome">
          <h2>{label(r.method)}</h2>
          <p>{outageSummary(lab, trials[r.task])}</p>
          <strong>
            {r.correct
              ? 'Valid plan'
              : r.decision === 'unsure'
                ? 'Unresolved'
                : r.decision === 'impossible'
                  ? 'A solution exists'
                  : 'Invalid plan'}{' '}
            · {r.seconds.toFixed(1)} seconds{r.changes !== null ? ' · ' + r.changes + ' changed' : ''}
          </strong>
          {r.findings.length > 0 && <p>Checks failed · {r.findings.join(', ')}</p>}
          {r.hidden && <p>The tab was hidden during this task. The clock continued.</p>}
          {r.touched && <p>You edited the outage. The result is checked against the assigned outage.</p>}
          <p>On the original schedule the minimum is two changes.</p>
          <details>
            <summary>One valid solution</summary>
            <p>
              {r.task === 'T'
                ? 'BR-101 moves to chamber B at 09:00. BR-102 stays on B and starts at 11:00.'
                : 'BR-103 moves to 11:00. BR-105 moves to 12:00. Both stay on the electrical bench.'}{' '}
              The remaining tests keep their original assignments.
            </p>
          </details>
        </section>
      ))}
      <p>
        The two outages differ. A single exercise cannot measure time savings in a real lab. Setup, access and
        Jira write-back were outside this exercise.
      </p>
      <div className="trial-row">
        <button className="button primary" onClick={save}>
          Download my results
        </button>
        <button className="button secondary" onClick={() => window.location.reload()}>
          Clear and restart
        </button>
      </div>
    </article>
  );
}
function Exercise() {
  const [role, setRole] = useState<Role | ''>('');
  const [seen, setSeen] = useState('');
  const [group, setGroup] = useState(() => {
    const id = new URLSearchParams(location.search).get('group') || '';
    return /^[ABCD]$/.test(id) ? id : 'ABCD'[crypto.getRandomValues(new Uint8Array(1))[0] % 4];
  });
  const [agreed, consent] = useState(false);
  const [running, run] = useState(false);
  const [results, done] = useState<Result[]>([]);
  const index = results.length;
  const next = groups[group][index];
  return (
    <main className="trial-main" id="stage" tabIndex={-1}>
      <header className="trial-header">
        <b>BenchRescue</b>
        <span>Offline exercise · Synthetic data</span>
      </header>
      {running && next ? (
        <Trial
          ordinal={index + 1}
          task={next[0]}
          method={next[1]}
          finish={(r) => {
            done([...results, r]);
            run(false);
            goTop();
          }}
        />
      ) : index === 2 ? (
        <Results results={results} group={group} role={role as Role} seen={seen} />
      ) : (
        <article className="start-trial">
          <small>{index ? 'Task 2 of 2' : 'Two short scheduling tasks'}</small>
          <h1>{index ? 'Ready for the other method?' : 'Can you keep eight tests on schedule?'}</h1>
          {!index ? (
            <>
              <p>
                Handle two different outages using the same eight bookings. Work once with a manual worksheet
                and once with BenchRescue. Meet every deadline and change as few bookings as possible.
              </p>
              <Brief />
              <p>
                Use <b>Review changes</b> to inspect your choice, then <b>Record decision</b> to finish. You
                can also report an impossible schedule or stop without a decision. Each timer runs from Start
                until you record your decision, even if you change tabs. The second task starts again with the
                original bookings.
              </p>
              <details className="reference">
                <summary>Read the original schedule before starting</summary>
                <Bookings />
              </details>
              <div className="profile">
                <label>
                  Your scheduling experience
                  <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    <option value="">Choose one</option>
                    {Object.entries(profiles).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Have you already seen a solution, walkthrough or demo?
                  <select value={seen} onChange={(e) => setSeen(e.target.value)}>
                    <option value="">Choose one</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
                <label>
                  Order group · Keep the suggested group unless assigned
                  <select value={group} onChange={(e) => setGroup(e.target.value)}>
                    {Object.keys(groups).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="privacy">
                Voluntary exercise. No name, account, external connection or sign-in. This tab holds your
                choices, edited-outage flag, timing, tab visibility flag, order, role and result. You decide
                whether to download or share them. Close or reload to discard the in-memory results.
              </p>
              <label className="pilot-agree">
                <input type="checkbox" checked={agreed} onChange={(e) => consent(e.target.checked)} />I
                understand and want to take part.
              </label>
            </>
          ) : (
            <>
              <p>
                Your first decision has been recorded in this tab. The timer is stopped. Your second task uses
                the same original bookings with a different outage.
              </p>
              <Brief />
            </>
          )}
          <div className="trial-row">
            <button
              className="button primary"
              disabled={!agreed || role === '' || !seen}
              onClick={() => {
                run(true);
                goTop();
              }}
            >
              Start task {index + 1}
            </button>
            <span>{label(next[1])}</span>
          </div>
        </article>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Exercise />);
