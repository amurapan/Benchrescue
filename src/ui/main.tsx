import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient, type Client } from './client';
import { Icon } from './Icon';
import { Planner } from './Planner';
import { ApplyDetails, ReviewDialog, IssuePanel, type Review } from './Review';
import { type Snapshot, type Scenario, emptyScenario } from '../core/model';
import { scopeScenario, type MoveScope } from '../core/scope';
import { checkInput } from '../core/input';
import { isSolution } from './presentation';
import {
  type PlanRecord,
  type ApplyRecord,
  type Project,
  type IssueState,
  AppError,
  errorMessage,
} from '../service/contracts';
import { sampleOutage } from '../fixtures/sample';
import './styles.css';

const DataEditor = React.lazy(() => import('./DataEditor').then((m) => ({ default: m.DataEditor })));
const routes = [
  ['recovery', 'Recovery planner', 'Planner'],
  ['data', 'Lab & test data', 'Lab data'],
  ['history', 'Activity', 'Activity'],
  ['guide', 'How it works', 'Guide'],
] as const;
type Page = (typeof routes)[number][0];
type Lab = { snapshot: Snapshot; canConfigure: boolean };

function App({ closePreview }: { closePreview?: () => void }) {
  const [previewing, setPreviewing] = useState(false);
  const preview = !!closePreview;
  const startPreview = () => {
    setPreviewing(true);
    window.scrollTo(0, 0);
  };
  const [client, setClient] = useState<Client>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectKey, setProjectKey] = useState('');
  const [lab, setLab] = useState<Lab>();
  const [page, setPage] = useState<Page>('recovery');
  const [busy, setBusy] = useState('Starting BenchRescue');
  const [error, setError] = useState('');
  const [draft, setScenario] = useState<Scenario>(emptyScenario);
  const [scope, setScope] = useState<MoveScope>('all');
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [selected, setSelected] = useState(0);
  const [review, setReview] = useState<Review>();
  const [confirmed, setConfirmed] = useState(false);
  const [applied, setApplied] = useState<ApplyRecord>();
  const [history, setHistory] = useState<ApplyRecord[]>([]);
  const [issue, setIssue] = useState<IssueState>();
  const [unconfigured, setUnconfigured] = useState(false);
  const initializing = useRef(false);
  const snapshot = lab?.snapshot;
  const sc = snapshot ? scopeScenario(snapshot, draft, scope) : draft;
  const scopeLocks = sc.frozenJobIds.filter((id) => !draft.frozenJobIds.includes(id));
  const top = () => window.scrollTo({ top: 0, behavior: 'instant' });
  async function task(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
      if (!review) top();
    } finally {
      setBusy('');
    }
  }
  function editScenario(next: Scenario) {
    // Never turn the temporary scope locks into manual commitments.
    setScenario({ ...next, frozenJobIds: next.frozenJobIds.filter((id) => !scopeLocks.includes(id)) });
    if (!next.outages.length) setScope('all');
    setPlans([]);
    setSelected(0);
    setApplied(undefined);
    setError('');
  }
  async function load(c: Client, key: string) {
    setHistory([]);
    setReview(undefined);
    setLab(undefined);
    setUnconfigured(false);
    editScenario(emptyScenario());
    setProjectKey(key);
    setPage('recovery');
    top();
    try {
      const r = await c.call<Lab>('load', { projectKey: key });
      setLab({ snapshot: r.snapshot, canConfigure: r.canConfigure });
      if (
        r.snapshot.origin === 'sample' &&
        !r.snapshot.equipment.some((e) => e.downtime.length) &&
        r.snapshot.equipment.some((e) => e.id === 'chamber-a') &&
        r.snapshot.horizonMinutes >= 180
      )
        setScenario(sampleOutage());
    } catch (e) {
      if (e instanceof AppError && e.code === 'NOT_CONFIGURED') {
        setUnconfigured(true);
        setPage('data');
      } else throw e;
    }
  }
  async function bootstrap() {
    await task('Loading workspace', async () => {
      const c = await createClient(preview);
      setClient(c);
      if (c.issuePanel) {
        setIssue(await c.call<IssueState>('issueSchedule'));
        return;
      }
      const b = await c.call<{ projects: Project[] }>('bootstrap');
      setProjects(b.projects);
      if (b.projects.length) await load(c, b.projects[0].key);
    });
  }
  useEffect(() => {
    if (initializing.current) return;
    initializing.current = true;
    void bootstrap();
  }, []);
  async function calculate() {
    if (!client || !snapshot) return;
    await task('Calculating and checking both schedules', async () => {
      const check = checkInput(snapshot, sc);
      if (check.findings.length) throw new Error(check.findings.map((f) => f.message).join(' '));
      const calculateOne = (objective: Scenario['objective']) =>
        client.call<PlanRecord>('calculate', {
          projectKey,
          expectedVersion: snapshot.version,
          scenario: { ...sc, objective },
        });
      const first = await calculateOne('least-disruption');
      const second = await calculateOne('earliest-finish');
      setPlans([first, second]);
      setSelected(!isSolution(first.result) && isSolution(second.result) ? 1 : 0);
      setApplied(undefined);
      top();
    });
  }
  async function openReview(id: string) {
    if (!client) return;
    await task('Rechecking access and source data', async () => {
      setReview(await client.call<Review>('preview', { id }));
      setConfirmed(false);
    });
  }
  async function importPlan(id: string) {
    if (!client) return;
    await task('Checking saved proposal', async () => {
      const p = await client.call<PlanRecord>('getPlan', { id });
      if (p.projectKey !== projectKey)
        throw new Error('Switch to the proposal’s Jira project before loading it.');
      if (Date.now() > Date.parse(p.expiresAt))
        throw new Error('This proposal expired. Prepare a new proposal.');
      const fresh = await client.call<Lab>('load', { projectKey });
      if (fresh.snapshot.version !== p.fingerprint)
        throw new Error(
          'The lab has changed since this proposal was prepared. Reload the lab and prepare a new proposal.',
        );
      setLab({ snapshot: fresh.snapshot, canConfigure: fresh.canConfigure });
      setSelected(0);
      setScope('all');
      setScenario(p.scenario);
      setPlans([p]);
      setApplied(undefined);
      top();
    });
  }
  async function apply() {
    if (preview || !client || !review || !confirmed || review.stale || review.expired || busy) return;
    await task('Applying and reading back each change', async () => {
      const record = await client.call<ApplyRecord>('apply', {
        id: review.plan.id,
        fingerprint: review.plan.fingerprint,
      });
      setReview(undefined);
      setConfirmed(false);
      setApplied(record);
      setPlans([]);
      setSelected(0);
      setPage('recovery');
      top();
      setScope('all');
      setScenario(emptyScenario());
      try {
        const current = await client.call<Lab>('load', { projectKey });
        setLab({ snapshot: current.snapshot, canConfigure: current.canConfigure });
      } catch (e) {
        setLab(undefined);
        throw new Error(
          'The update returned ' + record.status + '. Reload before continuing. ' + errorMessage(e),
        );
      }
    });
  }
  async function go(next: Page) {
    setPage(next);
    setError('');
    top();
    if (next === 'history' && client && snapshot) {
      setHistory([]);
      await task('Checking application history', async () =>
        setHistory(await client.call<ApplyRecord[]>('history', { projectKey })),
      );
    }
  }
  const reload = () => client && void task('Reloading lab', () => load(client, projectKey));
  if (previewing)
    return (
      <App
        closePreview={() => {
          setPreviewing(false);
          window.scrollTo(0, 0);
        }}
      />
    );
  if (client?.issuePanel) return <IssuePanel {...{ busy, error, issue }} />;
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <img src="./mark.svg" alt="" />
            BenchRescue
          </div>
          {preview ? (
            <>
              <span className="preview-note">Temporary example · No Jira access or changes</span>
              <button disabled={!!busy} className="button secondary end-preview" onClick={closePreview}>
                Exit preview
              </button>
            </>
          ) : (
            <>
              <nav aria-label="Main navigation">
                {routes.map(([key, name, short]) => (
                  <button
                    key={key}
                    aria-label={name}
                    aria-current={page === key ? 'page' : undefined}
                    disabled={!!busy}
                    onClick={() => void go(key)}
                  >
                    {short}
                  </button>
                ))}
              </nav>
              <div className="project">
                {client?.mode === 'local' ? (
                  <span className="environment">Local sandbox</span>
                ) : snapshot?.origin === 'sample' ? (
                  <span className="environment">Jira sample</span>
                ) : null}
                {projects.length > 0 && (
                  <label>
                    <select
                      aria-label="Jira project"
                      disabled={!!busy}
                      value={projectKey}
                      onChange={(e) => {
                        const key = e.target.value;
                        if (client) void task('Switching lab', () => load(client, key));
                      }}
                    >
                      {projects.map((p) => (
                        <option value={p.key} key={p.key}>
                          {p.key} · {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </>
          )}
        </div>
      </header>
      <main className="workspace">
        {error && !review && (
          <div role="alert" className="notice error">
            <Icon name="alert" size={18} />
            <span>{error}</span>
            <button className="icon-button" onClick={() => setError('')} aria-label="Dismiss error">
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {busy && !review && (
          <div role="status" className="busy-bar">
            <i className="spinner" />
            {busy}…
          </div>
        )}
        {page === 'recovery' && client && snapshot && (
          <Planner
            preview={preview}
            key={
              projectKey +
              '-' +
              (plans.length === 1 ? plans[0].id : 'planner') +
              '-' +
              (applied?.planId ?? '')
            }
            {...{ client, sc, plans, selected, applied, scope, scopeLocks }}
            onScopeChange={(next) => {
              editScenario(sc);
              setScope(next);
            }}
            s={snapshot}
            busy={!!busy}
            onChange={editScenario}
            onCalculate={() => void calculate()}
            onReview={(p) => void openReview(p.id)}
            onSelect={setSelected}
            onImport={importPlan}
            onReload={reload}
          />
        )}
        {page === 'data' && client && (snapshot || unconfigured) && (
          <React.Suspense fallback={<p>Loading lab editor…</p>}>
            <DataEditor
              startPreview={startPreview}
              key={projectKey}
              snapshot={snapshot}
              canConfigure={!!lab?.canConfigure}
              client={client}
              projectKey={projectKey}
              busy={!!busy}
              run={task}
              onSaved={async () => {
                await load(client, projectKey);
              }}
            />
          </React.Suspense>
        )}
        {page === 'history' && client && snapshot && (
          <>
            <div className="page-heading">
              <div>
                <h1>Activity</h1>
                <p>Your recent applications in {projectKey} · Last 90 days</p>
              </div>
            </div>
            {history.map((r) => (
              <div key={r.planId}>
                <ApplyDetails record={r} client={client} historical />
                {r.status !== 'complete' && (
                  <button
                    className="button secondary"
                    disabled={!!busy}
                    onClick={() => void openReview(r.planId)}
                  >
                    Review and retry unfinished changes
                  </button>
                )}
              </div>
            ))}
            {!history.length && !busy && !error && (
              <div className="empty-state">
                <h2>No applications yet</h2>
                <p>Reviewed changes appear here after you apply them.</p>
              </div>
            )}
          </>
        )}
        {page === 'guide' && <Guide startPreview={startPreview} local={client?.mode === 'local'} />}
        {!busy && !snapshot && page !== 'guide' && !(page === 'data' && unconfigured) && (
          <section className="empty-state">
            <h1>
              {unconfigured
                ? 'No lab in ' + projectKey
                : projects.length
                  ? 'Lab unavailable'
                  : 'Choose a Jira project'}
            </h1>
            {unconfigured ? (
              <button className="button primary" onClick={() => setPage('data')}>
                Set up lab
              </button>
            ) : (
              <>
                <p>
                  {projects.length
                    ? 'Check project and issue access, then reload or choose another project.'
                    : 'You need access to a Jira project to start.'}
                </p>
                <button
                  className="button secondary"
                  onClick={() => (projectKey ? reload() : void bootstrap())}
                >
                  Try again
                </button>
                {!preview && (
                  <button className="subtle" onClick={startPreview}>
                    Preview with sample data
                  </button>
                )}
              </>
            )}
          </section>
        )}
        {snapshot && page === 'recovery' && (
          <footer>
            {preview
              ? 'Temporary example · Discarded when you exit'
              : client?.mode === 'local'
                ? 'Synthetic sandbox · Changes stay in this browser'
                : snapshot.origin === 'sample'
                  ? 'Synthetic lab · Applying writes to real sample issues in Jira'
                  : 'Jira · Current user permissions'}
            <span>{snapshot.slotMinutes}-minute grid</span>
          </footer>
        )}
      </main>
      {review && (
        <ReviewDialog
          closePreview={closePreview}
          {...{ review, confirmed, error }}
          local={client?.mode === 'local'}
          onConfirm={setConfirmed}
          busy={!!busy}
          onClose={() => {
            setReview(undefined);
            setError('');
          }}
          onApply={() => void apply()}
        />
      )}
    </div>
  );
}

function Guide({ local, startPreview }: { local: boolean; startPreview: () => void }) {
  return (
    <article className="guide">
      <h1>How to recover a schedule</h1>
      <p>Use BenchRescue for one configured campaign of up to 12 tests over a maximum of 48 hours.</p>
      <button className="button secondary" onClick={startPreview}>
        Preview without creating issues
        <Icon name="arrow" size={16} />
      </button>
      {[
        [
          'Prepare the lab',
          'In Lab data, connect Jira tests to available equipment and qualified operators. Enter durations, release times, required deadlines or flexible targets, and prerequisites. Include setup in each duration. A project administrator can save changes.',
        ],
        [
          'Mark the outage',
          'Choose equipment and an offline interval in lab time. Inspect the blocked tests and try a direct switch. Lock any booking that must keep its time, equipment and operator. A lock can prevent recovery. Open “Can I just switch equipment?” to narrow the search to blocked tests or include their dependents. Select “All unlocked tests” to lift that restriction. Your own locks stay in place.',
        ],
        [
          'Choose a plan',
          'Both options protect required deadlines and first minimize total target lateness. Least disruption then favors fewer changes. Earlier completion favors a lower sum of finish times. Toggle Before and Proposed to inspect the difference.',
        ],
        [
          'Review and apply',
          local
            ? 'In the local sandbox, records stay in this browser.'
            : 'Review every assignment and all new downtime. Only confirmation writes schedule properties under your Jira permissions. Activity shows read-back and recovery for partial writes. Open a linked issue and its Test schedule panel to verify.',
        ],
      ].map(([title, text], i) => (
        <section key={title}>
          <span>{i + 1}</span>
          <div>
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
        </section>
      ))}
      <details className="more">
        <summary>What each result means</summary>
        <p>
          Optimal means proven best on the specified grid. A valid plan found at the search limit has passed
          the checks, but another plan may be better.
        </p>
        <p>
          Infeasible means no complete solution exists within the supplied constraints. Timeout means the
          search stopped before a solution or a proof was found.
        </p>
        <p>
          Each operator and bench handles one test at a time. Tests run continuously with one qualified
          operator. Verify equipment and safety conditions separately before dispatch.
        </p>
      </details>
      <details className="more">
        <summary>Use Rovo and MCP</summary>
        <p>
          Ask BenchRescue Coordinator to read your project’s schedule, then give it the exact equipment ID and
          outage times with UTC offsets. Ask it to prepare a proposal. In Planner, select Open proposal and
          paste the ID within 30 minutes.
        </p>
        <p>
          For external MCP, an administrator must enable access. First open the Forge app and grant user
          access. Four tools can read, simulate, prepare and explain. Only you can approve and apply in this
          app.
        </p>
      </details>
    </article>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
