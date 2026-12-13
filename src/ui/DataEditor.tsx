import { useEffect, useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { titleFor } from './presentation';
import { Icon } from './Icon';
import type { Client } from './client';
import {
  type Snapshot,
  type Job,
  type Interval,
  timeLabel,
  emptyScenario,
  snapshotSchema,
} from '../core/model';
import { checkInput } from '../core/input';
import { sampleSnapshot } from '../fixtures/sample';

interface Props {
  startPreview: () => void;
  snapshot?: Snapshot;
  canConfigure: boolean;
  client?: Client;
  projectKey: string;
  busy: boolean;
  run: (label: string, work: () => Promise<void>) => Promise<void>;
  onSaved: () => Promise<void>;
}
function emptyLab(projectKey: string): Snapshot {
  const s = sampleSnapshot();
  s.projectKey = projectKey || 'BR';
  s.title = 'My test lab';
  s.origin = 'import';
  s.jobs = [];
  s.equipment = [
    {
      id: 'bench-1',
      name: 'Test bench 1',
      kind: 'General',
      availability: [
        { start: 0, end: 480 },
        { start: 1440, end: 1920 },
      ],
      downtime: [],
    },
  ];
  s.operators = [
    {
      id: 'operator-1',
      name: 'Lab operator',
      availability: [
        { start: 0, end: 480 },
        { start: 1440, end: 1920 },
      ],
      skills: [{ name: 'general', validUntil: 1920 }],
    },
  ];
  return s;
}
const isoToLocal = (iso: string, zone: string) =>
  Temporal.Instant.from(iso).toZonedDateTimeISO(zone).toPlainDateTime().toString({ smallestUnit: 'minute' });
export function localToIso(value: string, zone: string) {
  return Temporal.PlainDateTime.from(value)
    .toZonedDateTime(zone, { disambiguation: 'reject' })
    .toInstant()
    .toString();
}
function SkillInput({
  label,
  skills,
  onChange,
}: {
  label: string;
  skills: string[];
  onChange: (v: string[]) => void;
}) {
  const [typing, setTyping] = useState<string>();
  return (
    <input
      aria-label={label}
      value={typing ?? skills.join(', ')}
      onChange={(e) => {
        setTyping(e.target.value);
        onChange([
          ...new Set(
            e.target.value
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
          ),
        ]);
      }}
      onBlur={() => setTyping(undefined)}
    />
  );
}
function TimeSelect({
  s,
  value,
  onChange,
  label,
  disabled,
}: {
  s: Snapshot;
  value: number;
  onChange: (n: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const values = [
    ...new Set([
      value,
      ...Array.from(
        { length: Math.floor(s.horizonMinutes / s.slotMinutes) + 1 },
        (_, i) => i * s.slotMinutes,
      ),
    ]),
  ].sort((a, b) => a - b);
  return (
    <select aria-label={label} disabled={disabled} value={value} onChange={(e) => onChange(+e.target.value)}>
      {values.map((n) => (
        <option key={n} value={n}>
          {timeLabel(s, n, true)}
        </option>
      ))}
    </select>
  );
}
function Windows({
  s,
  windows,
  onChange,
  label,
}: {
  s: Snapshot;
  windows: Interval[];
  onChange: (w: Interval[]) => void;
  label: string;
}) {
  return (
    <div className="window-editor">
      {windows.map((w, i) => (
        <div className="window-row" key={i}>
          <TimeSelect
            s={s}
            value={w.start}
            label={`${label} ${i + 1} starts`}
            onChange={(n) => onChange(windows.map((v, k) => (k === i ? { ...v, start: n } : v)))}
          />
          <span>to</span>
          <TimeSelect
            s={s}
            value={w.end}
            label={`${label} ${i + 1} ends`}
            onChange={(n) => onChange(windows.map((v, k) => (k === i ? { ...v, end: n } : v)))}
          />
          <button
            className="icon-button"
            aria-label={`Remove ${label} ${i + 1}`}
            onClick={() => onChange(windows.filter((_, k) => k !== i))}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      ))}
      <button
        className="text-button"
        disabled={windows.length >= 10}
        onClick={() => onChange([...windows, { start: 0, end: Math.min(480, s.horizonMinutes) }])}
      >
        <Icon name="plus" size={14} />
        Add window
      </button>
    </div>
  );
}
export function DataEditor({
  startPreview,
  snapshot,
  canConfigure,
  client,
  projectKey,
  busy,
  run,
  onSaved,
}: Props) {
  const [section, setSection] = useState<'time' | 'resources' | 'tests'>(snapshot ? 'tests' : 'time');
  const [own, setOwn] = useState(false);
  const [draft, setDraft] = useState<Snapshot>(() => snapshot ?? emptyLab(projectKey));
  const [advanced, setAdvanced] = useState(false),
    [raw, setRaw] = useState(''),
    [seedConfirm, setSeedConfirm] = useState(false);
  const [issues, setIssues] = useState<{ key: string; summary: string }[]>([]),
    [message, setMessage] = useState(''),
    [expanded, setExpanded] = useState<string>();
  useEffect(() => {
    setDraft(structuredClone(snapshot ?? emptyLab(projectKey)));
    setMessage('');
    setSeedConfirm(false);
    setIssues([]);
    setRaw('');
    setAdvanced(false);
    setExpanded(undefined);
  }, [snapshot, projectKey]);
  const changeJob = (id: string, patch: Partial<Job>) =>
    setDraft({ ...draft, jobs: draft.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) });
  const validation = checkInput(draft, emptyScenario());
  const locked = !!snapshot && !canConfigure;
  function addIssue(issue: { key: string; summary: string }) {
    if (draft.jobs.some((j) => j.issueKey === issue.key) || draft.jobs.length >= 12) return;
    const id = issue.key.toLowerCase(),
      equipment = draft.equipment[0],
      operator = draft.operators[0];
    const start = draft.jobs.length * draft.slotMinutes;
    const j: Job = {
      id,
      issueKey: issue.key,
      summary: issue.summary,
      duration: draft.slotMinutes,
      release: 0,
      deadline: Math.min(480, draft.horizonMinutes),
      deadlineType: 'hard',
      dependencies: [],
      equipmentIds: [equipment.id],
      requiredSkills: operator.skills.map((k) => k.name),
      frozen: false,
      baseline: { jobId: id, start, equipmentId: equipment.id, operatorId: operator.id },
    };
    setDraft({ ...draft, jobs: [...draft.jobs, j], origin: 'import' });
    setExpanded(id);
  }
  function importJson(value: string) {
    try {
      const parsed = snapshotSchema.safeParse(JSON.parse(value));
      if (!parsed.success) {
        setMessage(
          'The file does not match the lab schema: ' +
            parsed.error.issues
              .slice(0, 3)
              .map((e) => e.path.join('.') + ': ' + e.message)
              .join(' · '),
        );
        return;
      }
      const checked = checkInput(parsed.data, emptyScenario());
      if (checked.findings.length) {
        setMessage(
          'The lab configuration needs attention: ' +
            checked.findings
              .slice(0, 3)
              .map((f) => f.message)
              .join(' · '),
        );
        return;
      }
      if (parsed.data.projectKey !== projectKey) {
        setMessage(
          'This file belongs to ' + parsed.data.projectKey + '. Select that project before importing.',
        );
        return;
      }
      setDraft(parsed.data);
      setSection('tests');
      setMessage('Configuration imported into the editor. Check it, then save.');
      setAdvanced(false);
    } catch {
      setMessage('This is not valid JSON. No lab data was changed.');
    }
  }
  function exportJson() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'benchrescue-lab.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{snapshot ? 'Lab data' : 'Set up ' + projectKey}</h1>
          <p>
            {snapshot
              ? draft.title + ' · ' + draft.timezone
              : 'Choose a sample campaign or connect your own Jira issues.'}
          </p>
        </div>
        {(snapshot || own) && (
          <button className="button secondary" onClick={exportJson}>
            <Icon name="download" size={17} />
            Export lab
          </button>
        )}
      </div>
      {!snapshot && (
        <div className="setup-options">
          <button disabled={busy} aria-pressed={!own} onClick={() => setOwn(false)}>
            Try a sample
          </button>
          <button
            disabled={busy}
            aria-pressed={own}
            onClick={() => {
              setOwn(true);
              setSeedConfirm(false);
            }}
          >
            Use existing issues
          </button>
        </div>
      )}
      {!snapshot && !own && (
        <section className="card setup-card">
          <div className="setup-preview" aria-hidden="true">
            <div>
              <span>09:00</span>
              <span>10:00</span>
              <span>11:00</span>
              <span>12:00</span>
            </div>
            <div>
              <i>Chamber A offline</i>
            </div>
            <div>
              <span>Cold start</span>
              <span>Drift test</span>
            </div>
          </div>
          <h2>A thermal chamber fails at 09:00</h2>
          <p>
            A battery test must finish by 10:00. Can the second chamber take it without missing a deadline?
          </p>
          <button className="button primary try-preview" disabled={busy} onClick={startPreview}>
            Preview without creating issues <Icon name="arrow" size={16} />
          </button>
          <h3>Run it in Jira</h3>
          <p>
            Create eight clearly labeled synthetic issues in{' '}
            <strong>{projectKey || 'a selected project'}</strong>, with three equipment resources and two
            sample operators. Requires project administration permission. The records remain in Jira until you
            remove them.
          </p>
          <label className="confirmation">
            <input type="checkbox" checked={seedConfirm} onChange={(e) => setSeedConfirm(e.target.checked)} />
            Create eight sample issues in this project.
          </label>
          <button
            className="button primary"
            disabled={!seedConfirm || !projectKey || busy}
            onClick={() =>
              client &&
              void run('Creating the sample lab', async () => {
                await client.call('seed', { projectKey });
                await onSaved();
              })
            }
          >
            Create sample lab
            <Icon name="arrow" size={17} />
          </button>
        </section>
      )}
      {message && (
        <div className="notice info" role="status">
          <Icon name="info" />
          <span>{message}</span>
        </div>
      )}
      {(snapshot || own) && (
        <>
          <div className="editor-section-tabs">
            {(
              [
                ['time', 'Planning period'],
                ['resources', 'Equipment & people'],
                ['tests', 'Tests (' + draft.jobs.length + ')'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                disabled={busy}
                aria-pressed={section === key}
                onClick={() => setSection(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <fieldset className="editor-fieldset" disabled={locked || busy}>
            {section === 'time' && (
              <section className="card padded lab-basics">
                <h2>Planning period</h2>
                <div className="form-grid">
                  <label>
                    Lab name
                    <input
                      value={draft.title}
                      maxLength={120}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    />
                  </label>
                  <label>
                    Display time zone
                    <select
                      value={draft.timezone}
                      onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
                    >
                      {[
                        ...new Set([
                          draft.timezone,
                          'Asia/Almaty',
                          'UTC',
                          'Europe/London',
                          'Europe/Berlin',
                          'America/New_York',
                          'America/Los_Angeles',
                          'Asia/Singapore',
                        ]),
                      ].map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Planning starts · {draft.timezone}
                    <input
                      type="datetime-local"
                      disabled={draft.jobs.some((j) => j.sourcePlanId)}
                      value={isoToLocal(draft.startsAt, draft.timezone)}
                      onChange={(e) => {
                        try {
                          setDraft({ ...draft, startsAt: localToIso(e.target.value, draft.timezone) });
                          setMessage('');
                        } catch {
                          setMessage(
                            'This local time is missing or ambiguous due to a clock change. Choose another time.',
                          );
                        }
                      }}
                    />
                  </label>
                  <label>
                    Start grid
                    <select
                      value={draft.slotMinutes}
                      onChange={(e) => setDraft({ ...draft, slotMinutes: +e.target.value })}
                    >
                      {[15, 30, 60].map((n) => (
                        <option value={n} key={n}>
                          {n} minutes
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="muted">
                  Horizon ends {timeLabel(draft, draft.horizonMinutes, true)}. Tests require one equipment
                  resource and one operator throughout. Include setup time in duration.
                </p>
              </section>
            )}
            {section === 'resources' && (
              <div className="data-catalog">
                <section className="card padded">
                  <h2>Equipment & availability</h2>
                  {draft.equipment.map((e, i) => (
                    <details className="catalog-detail" key={e.id}>
                      <summary>
                        <span className="equipment-symbol">
                          <Icon name="grid" />
                        </span>
                        <div>
                          <strong>{e.name}</strong>
                          <small>
                            {e.availability.length} working windows · {e.downtime.length} outages
                          </small>
                        </div>
                        <Icon name="plus" size={16} />
                      </summary>
                      <div className="catalog-content">
                        <label>
                          Equipment name
                          <input
                            aria-label={`${e.id} name`}
                            value={e.name}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                equipment: draft.equipment.map((x, k) =>
                                  k === i ? { ...x, name: event.target.value } : x,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>Working windows</label>
                        <Windows
                          s={draft}
                          windows={e.availability}
                          label={`${e.name} availability`}
                          onChange={(availability) =>
                            setDraft({
                              ...draft,
                              equipment: draft.equipment.map((x, k) =>
                                k === i ? { ...x, availability } : x,
                              ),
                            })
                          }
                        />
                        <label>Unavailable windows</label>
                        <Windows
                          s={draft}
                          windows={e.downtime}
                          label={`${e.name} downtime`}
                          onChange={(downtime) =>
                            setDraft({
                              ...draft,
                              equipment: draft.equipment.map((x, k) => (k === i ? { ...x, downtime } : x)),
                            })
                          }
                        />
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={e.calibrationUntil !== undefined}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                equipment: draft.equipment.map((x, k) => {
                                  if (k !== i) return x;
                                  if (event.target.checked)
                                    return { ...x, calibrationUntil: draft.horizonMinutes };
                                  const { calibrationUntil, ...rest } = x;
                                  return rest;
                                }),
                              })
                            }
                          />
                          Enforce calibration expiry for {e.name}
                        </label>
                        {e.calibrationUntil !== undefined ? (
                          <label>
                            Calibration valid until
                            <TimeSelect
                              s={draft}
                              value={e.calibrationUntil ?? draft.horizonMinutes}
                              label={`${e.name} calibration expires`}
                              onChange={(calibrationUntil) =>
                                setDraft({
                                  ...draft,
                                  equipment: draft.equipment.map((x, k) =>
                                    k === i ? { ...x, calibrationUntil } : x,
                                  ),
                                })
                              }
                            />
                          </label>
                        ) : (
                          <p className="muted">
                            Calibration expiry is not included in this model. Enter a verified expiry to
                            enforce it.
                          </p>
                        )}
                      </div>
                    </details>
                  ))}
                  <button
                    className="text-button"
                    disabled={draft.equipment.length >= 8}
                    onClick={() => {
                      const id = 'bench-' + crypto.randomUUID().slice(0, 8);
                      setDraft({
                        ...draft,
                        equipment: [
                          ...draft.equipment,
                          {
                            id,
                            name: 'New test bench',
                            kind: 'General',
                            availability: [{ start: 0, end: Math.min(480, draft.horizonMinutes) }],
                            downtime: [],
                          },
                        ],
                      });
                    }}
                  >
                    <Icon name="plus" size={15} />
                    Add equipment
                  </button>
                </section>
                <section className="card padded">
                  <h2>People & qualifications</h2>
                  {draft.operators.map((o, i) => (
                    <details className="catalog-detail" key={o.id}>
                      <summary>
                        <span className="avatar">{o.name[0] || '?'}</span>
                        <div>
                          <strong>{o.name}</strong>
                          <small>
                            {o.skills.map((k) => k.name).join(' · ') || 'No qualifications declared'}
                          </small>
                        </div>
                        <Icon name="plus" size={16} />
                      </summary>
                      <div className="catalog-content">
                        <label>
                          Name
                          <input
                            aria-label={`${o.id} name`}
                            value={o.name}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                operators: draft.operators.map((x, k) =>
                                  k === i ? { ...x, name: event.target.value } : x,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>Working windows</label>
                        <Windows
                          s={draft}
                          windows={o.availability}
                          label={`${o.name} availability`}
                          onChange={(availability) =>
                            setDraft({
                              ...draft,
                              operators: draft.operators.map((x, k) =>
                                k === i ? { ...x, availability } : x,
                              ),
                            })
                          }
                        />
                        <label>
                          Qualifications · comma separated
                          <SkillInput
                            label={`${o.name} qualifications`}
                            skills={o.skills.map((k) => k.name)}
                            onChange={(names) =>
                              setDraft({
                                ...draft,
                                operators: draft.operators.map((x, k) =>
                                  k === i
                                    ? {
                                        ...x,
                                        skills: names.map(
                                          (name) =>
                                            x.skills.find((skill) => skill.name === name) ?? {
                                              name,
                                              validUntil: draft.horizonMinutes,
                                            },
                                        ),
                                      }
                                    : x,
                                ),
                              })
                            }
                          />
                        </label>
                        {o.skills.map((skill) => (
                          <label key={skill.name}>
                            {skill.name} · valid until
                            <TimeSelect
                              s={draft}
                              value={skill.validUntil}
                              label={`${o.name} ${skill.name} valid until`}
                              onChange={(validUntil) =>
                                setDraft({
                                  ...draft,
                                  operators: draft.operators.map((x, k) =>
                                    k === i
                                      ? {
                                          ...x,
                                          skills: x.skills.map((v) =>
                                            v.name === skill.name ? { ...v, validUntil } : v,
                                          ),
                                        }
                                      : x,
                                  ),
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                  ))}
                  <button
                    className="text-button"
                    disabled={draft.operators.length >= 8}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        operators: [
                          ...draft.operators,
                          {
                            id: 'operator-' + crypto.randomUUID().slice(0, 8),
                            name: 'New lab operator',
                            availability: [{ start: 0, end: Math.min(480, draft.horizonMinutes) }],
                            skills: [],
                          },
                        ],
                      })
                    }
                  >
                    <Icon name="plus" size={15} />
                    Add operator
                  </button>
                  <p className="muted">
                    Qualifications are lab declarations. BenchRescue checks their validity windows; it does
                    not certify people.
                  </p>
                </section>
              </div>
            )}
            {section === 'tests' && (
              <section className="card data-editor">
                <div className="section-head">
                  <div>
                    <h2>
                      Tests & constraints <span className="count">{draft.jobs.length} / 12</span>
                    </h2>
                    <p>
                      {locked
                        ? 'Read-only: project administrator permission is required to save.'
                        : 'Select real Jira issues, then define what each test needs.'}
                    </p>
                  </div>
                  <button
                    className="button secondary"
                    disabled={!projectKey}
                    onClick={() =>
                      client &&
                      void run('Finding accessible Jira issues', async () =>
                        setIssues(await client.call('searchIssues', { projectKey })),
                      )
                    }
                  >
                    Browse Jira issues
                  </button>
                </div>
                {issues.length > 0 && (
                  <div className="issue-picker">
                    {issues.map((i) => (
                      <div className="issue-choice" key={i.key}>
                        <div>
                          <strong>{i.key}</strong> {i.summary}
                        </div>
                        <button
                          className="text-button"
                          disabled={draft.jobs.some((j) => j.issueKey === i.key) || draft.jobs.length >= 12}
                          onClick={() => addIssue(i)}
                        >
                          {draft.jobs.some((j) => j.issueKey === i.key) ? 'Added' : 'Add test'}
                        </button>
                      </div>
                    ))}
                    <p className="muted">
                      Showing up to 50 recently updated accessible issues. Initial assignments are editable;
                      confirm them against the actual lab plan.
                    </p>
                  </div>
                )}
                {draft.jobs.length ? (
                  <div className="table-scroll">
                    <table className="edit-table">
                      <thead>
                        <tr>
                          <th>TEST</th>
                          <th>DURATION</th>
                          <th>DEADLINE</th>
                          <th>POLICY</th>
                          <th>DETAILS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {draft.jobs.map((j) => (
                          <TestEditorRow
                            key={j.id}
                            job={j}
                            draft={draft}
                            expanded={expanded === j.id}
                            onExpand={() => setExpanded(expanded === j.id ? undefined : j.id)}
                            onChange={(patch) => changeJob(j.id, patch)}
                            onRemove={() =>
                              setDraft({ ...draft, jobs: draft.jobs.filter((x) => x.id !== j.id) })
                            }
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="padded muted">
                    No tests connected yet. Use Browse Jira issues to add your first test.
                  </div>
                )}
              </section>
            )}
            <div className="editor-actions">
              <button
                className="text-button"
                onClick={() => {
                  if (!advanced) setRaw(JSON.stringify(draft, null, 2));
                  setAdvanced(!advanced);
                }}
              >
                {advanced ? 'Close' : 'Open'} JSON editor
              </button>
              <label className="button secondary upload-label">
                Import JSON
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 200000) {
                        setMessage('Keep the configuration below 200 KB.');
                        return;
                      }
                      importJson(await f.text());
                    }
                  }}
                />
              </label>
              <button
                className="button secondary"
                onClick={() =>
                  setMessage(
                    validation.findings.length
                      ? validation.findings.map((f) => f.message).join(' ')
                      : 'Configuration is valid. Jira access is checked when saving.',
                  )
                }
              >
                Validate
              </button>
              {!snapshot && section !== 'tests' && (
                <button
                  className="button secondary"
                  onClick={() => setSection(section === 'time' ? 'resources' : 'tests')}
                >
                  Next
                  <Icon name="arrow" size={16} />
                </button>
              )}
              <button
                className="button primary"
                disabled={!projectKey || !draft.jobs.length || advanced}
                onClick={() =>
                  client &&
                  void run('Validating and saving lab data', async () => {
                    if (draft.projectKey !== projectKey)
                      throw new Error('Select the Jira project that owns this lab.');
                    await client.call('configure', { snapshot: draft, expectedVersion: snapshot?.version });
                    await onSaved();
                  })
                }
              >
                Save lab data
                <Icon name="check" size={16} />
              </button>
            </div>
            {advanced && (
              <div className="json-editor">
                <p>
                  Advanced import/export format. Times inside the model are minute offsets from{' '}
                  {draft.startsAt}. Input is validated before it enters the editor.
                </p>
                <textarea
                  aria-label="Full lab configuration JSON"
                  spellCheck={false}
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                />
                <button className="button secondary" onClick={() => importJson(raw)}>
                  Use this JSON
                </button>
              </div>
            )}
          </fieldset>
        </>
      )}
      {locked && (
        <p className="muted">
          Ask a project administrator to update constraints. You can still calculate recovery proposals with
          your own Jira read access.
        </p>
      )}
    </>
  );
}
function TestEditorRow({
  job: j,
  draft: s,
  expanded,
  onExpand,
  onChange,
  onRemove,
}: {
  job: Job;
  draft: Snapshot;
  expanded: boolean;
  onExpand: () => void;
  onChange: (p: Partial<Job>) => void;
  onRemove: () => void;
}) {
  return (
    <>
      <tr>
        <td>
          <strong>{j.issueKey}</strong>
          <small>{titleFor(j)}</small>
        </td>
        <td>
          <input
            aria-label={`${j.issueKey} duration`}
            disabled={!!j.sourcePlanId}
            type="number"
            min={s.slotMinutes}
            step={s.slotMinutes}
            max={480}
            value={j.duration}
            onChange={(e) => onChange({ duration: +e.target.value })}
          />
          <small>minutes</small>
        </td>
        <td>
          <TimeSelect
            s={s}
            label={`${j.issueKey} deadline`}
            value={j.deadline}
            onChange={(deadline) => onChange({ deadline })}
          />
        </td>
        <td>
          <select
            aria-label={`${j.issueKey} deadline policy`}
            value={j.deadlineType}
            onChange={(e) => onChange({ deadlineType: e.target.value as 'hard' | 'target' })}
          >
            <option value="hard">Required</option>
            <option value="target">Target · may be late</option>
          </select>
        </td>
        <td>
          <button
            className="text-button"
            aria-expanded={expanded}
            aria-label={`Edit ${j.issueKey} constraints`}
            onClick={onExpand}
          >
            <Icon name={expanded ? 'close' : 'plus'} size={17} />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={5} className="test-expanded">
            <div className="form-grid">
              <label>
                Ready to start
                <TimeSelect
                  s={s}
                  label={`${j.issueKey} ready to start`}
                  value={j.release}
                  onChange={(release) => onChange({ release })}
                />
              </label>
              <label>
                Required qualifications
                <SkillInput
                  label={`${j.issueKey} required skills`}
                  skills={j.requiredSkills}
                  onChange={(requiredSkills) => onChange({ requiredSkills })}
                />
              </label>
              <div className="checklist">
                <span>Eligible equipment</span>
                {s.equipment.map((e) => (
                  <label key={e.id}>
                    <input
                      type="checkbox"
                      checked={j.equipmentIds.includes(e.id)}
                      onChange={(event) =>
                        onChange({
                          equipmentIds: event.target.checked
                            ? [...j.equipmentIds, e.id]
                            : j.equipmentIds.filter((id) => id !== e.id),
                        })
                      }
                    />
                    {e.name}
                  </label>
                ))}
              </div>
              <div className="checklist">
                <span>Prerequisites · must finish first</span>
                {s.jobs
                  .filter((x) => x.id !== j.id)
                  .map((other) => (
                    <label key={other.id}>
                      <input
                        type="checkbox"
                        checked={j.dependencies.includes(other.id)}
                        onChange={(event) =>
                          onChange({
                            dependencies: event.target.checked
                              ? [...j.dependencies, other.id]
                              : j.dependencies.filter((id) => id !== other.id),
                          })
                        }
                      />
                      {other.issueKey}
                    </label>
                  ))}
              </div>
            </div>
            <h3>Current assignment{j.sourcePlanId ? ' · read from applied Jira schedule' : ''}</h3>
            <div className="form-grid three">
              <label>
                Starts
                <TimeSelect
                  s={s}
                  disabled={!!j.sourcePlanId}
                  label={`${j.issueKey} current start`}
                  value={j.baseline.start}
                  onChange={(start) => onChange({ baseline: { ...j.baseline, start } })}
                />
              </label>
              <label>
                Equipment
                <select
                  aria-label={`${j.issueKey} current equipment`}
                  disabled={!!j.sourcePlanId}
                  value={j.baseline.equipmentId}
                  onChange={(e) => onChange({ baseline: { ...j.baseline, equipmentId: e.target.value } })}
                >
                  {s.equipment.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Operator
                <select
                  aria-label={`${j.issueKey} current operator`}
                  disabled={!!j.sourcePlanId}
                  value={j.baseline.operatorId}
                  onChange={(e) => onChange({ baseline: { ...j.baseline, operatorId: e.target.value } })}
                >
                  {s.operators.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="test-detail-footer">
              <label className="confirmation">
                <input
                  type="checkbox"
                  checked={j.frozen}
                  onChange={(e) => onChange({ frozen: e.target.checked })}
                />
                Lock this assignment for every scenario
              </label>
              <button className="text-button" onClick={onRemove}>
                Remove from this lab
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
