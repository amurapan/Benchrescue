import { MovePath } from './MovePath';
import React, { useState, useRef, useEffect } from 'react';
import {
  type Snapshot,
  type Job,
  type Assignment,
  type Scenario,
  type SolveResult,
  overlaps,
  timeLabel,
  sameAssignment,
} from '../core/model';
import { personName, equipmentName, keyFor, explainMove } from '../core/explain';
import { dayLabel, titleFor, range } from './presentation';
import { Icon } from './Icon';
import type { Client } from './client';

interface Props {
  s: Snapshot;
  sc: Scenario;
  result?: SolveResult;
  client: Client;
  onLock?: (id: string) => void;
  scopeLocks?: string[];
  busy: boolean;
  selectedJob?: string;
  onInspect: (id?: string) => void;
}

export function IssueLink({ client, issueKey }: { client: Client; issueKey: string }) {
  return client.mode === 'forge' ? (
    <button className="issue-link" onClick={() => void client.openIssue(issueKey)}>
      {issueKey}
      <Icon name="external" size={12} />
    </button>
  ) : (
    <span className="code">{issueKey}</span>
  );
}
export function Lock({
  held = false,
  j,
  sc,
  busy,
  onLock,
}: {
  j: Job;
  held?: boolean;
  sc: Scenario;
  busy: boolean;
  onLock: (id: string) => void;
}) {
  const locked = j.frozen || sc.frozenJobIds.includes(j.id);
  return (
    <button
      className={'lock-button' + (locked ? ' locked' : '')}
      onClick={() => onLock(j.id)}
      disabled={busy || j.frozen || held}
      aria-pressed={locked}
      aria-label={
        j.frozen
          ? j.issueKey + ' fixed in lab'
          : held
            ? j.issueKey + ' held by move restriction'
            : (locked ? 'Unlock ' : 'Lock ') + j.issueKey
      }
    >
      <Icon name={locked ? 'lock' : 'unlock'} size={15} />
      {j.frozen ? 'Fixed in lab' : held ? 'Held for check' : locked ? 'Unlock' : 'Lock'}
    </button>
  );
}
function EquipmentGlyph({ kind }: { kind: string }) {
  return (
    <svg
      className="instrument"
      aria-hidden="true"
      viewBox="0 0 32 36"
      width="29"
      height="34"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {kind.toLowerCase().includes('electr') ? (
        <>
          <rect x="1.5" y="7.5" width="29" height="19" rx="2" />
          <rect x="5" y="11" width="14" height="12" rx="1" />
          <path d="M7 17h3l2-4 2 8 2-4h1M5 29h3m16 0h3m-4-8h4" />
          <circle cx="25" cy="14" r="2.2" />
        </>
      ) : (
        <>
          <rect x="4" y="2" width="24" height="30" rx="2.5" />
          <path d="M4 8h24M4 26h24M8 34h2m12 0h2M8 5h3m12 0h1M24 15v4M9 29h6m2 0h6" />
          <rect x="8" y="11.5" width="12" height="11" rx="1" />
          <path d="m11 17 3-3m0 5 3-3" />
        </>
      )}
    </svg>
  );
}
export function Schedule({ s, sc, scopeLocks, result, client, onLock, busy, selectedJob, onInspect }: Props) {
  const [requestedDay, setDay] = useState(() => Math.floor((sc.outages[0]?.start ?? 0) / 1440));
  const [before, setBefore] = useState(false);
  const [trace, setTrace] = useState<number>();
  const current = trace === undefined ? undefined : result?.changes[trace];
  const sheet = useRef<HTMLDivElement>(null);
  const focusChange = (index: number) => {
    const c = result?.changes[index];
    if (!c) return;
    setDay(Math.floor(c.after.start / 1440));
    setBefore(false);
    onInspect();
    setTrace(index);
  };
  useEffect(() => {
    const viewport = sheet.current;
    if (!viewport || !current) return;
    const target = viewport.querySelector('.trace-target');
    if (target) {
      const bounds = target.getBoundingClientRect(),
        box = viewport.getBoundingClientRect();
      const rail = viewport.querySelector('.resource-name')?.getBoundingClientRect().width ?? 0;
      const scale = viewport.offsetWidth ? box.width / viewport.offsetWidth : 1;
      if (bounds.right > box.right || bounds.left < box.left + rail)
        viewport.scrollLeft += (bounds.left - box.left - rail) / (scale || 1) - 12;
    }
  }, [current]);
  const isShift =
    current &&
    (current.before.equipmentId !== current.after.equipmentId ||
      current.before.start !== current.after.start);
  const days = Math.ceil(s.horizonMinutes / 1440);
  const day = Math.min(requestedDay, days - 1),
    dayBase = day * 1440,
    dayEnd = Math.min(dayBase + 1440, s.horizonMinutes);
  const isAfter = !!result && !before;
  const baseline = s.jobs.map((j) => j.baseline);
  const assignments = isAfter ? result!.assignments : baseline;
  const job = (a: Assignment) => s.jobs.find((j) => j.id === a.jobId)!;
  const windows = [
    ...s.equipment.flatMap((e) => [...e.availability, ...e.downtime]),
    ...sc.outages,
    ...[...baseline, ...(result?.assignments ?? [])].map((a) => ({
      start: a.start,
      end: a.start + job(a).duration,
    })),
  ].filter((w) => w.start < dayEnd && w.end > dayBase);
  const start = windows.length
    ? Math.max(dayBase, Math.floor(Math.min(...windows.map((w) => w.start)) / 60) * 60)
    : dayBase;
  const end = windows.length
    ? Math.min(dayEnd, Math.ceil(Math.max(...windows.map((w) => w.end)) / 60) * 60)
    : Math.min(dayEnd, dayBase + 480);
  const span = Math.max(1, end - start);
  const tick = span <= 600 ? 60 : span <= 960 ? 120 : 180;
  const ticks = Array.from({ length: Math.ceil(span / tick) }, (_, i) => start + i * tick)
    .filter((v) => v === start || end - v > tick * 0.54)
    .concat(end);
  const left = (m: number) => ((m - start) * 100) / span + '%';
  const position = (a: number, b: number) => ({
    left: left(Math.max(a, start)),
    width: ((Math.min(b, end) - Math.max(a, start)) * 100) / span + '%',
  });
  const inspected = s.jobs.find((j) => j.id === selectedJob);
  const at = assignments.find((a) => a.jobId === selectedJob);
  return (
    <section className="schedule" aria-label="Equipment schedule">
      <div className="ruler-head">
        <div className="day-tabs" aria-label="Schedule date">
          {Array.from({ length: days }, (_, i) => (
            <button
              key={i}
              aria-pressed={day === i}
              onClick={() => {
                setDay(i);
                onInspect();
                setTrace(undefined);
              }}
            >
              {dayLabel(s, i * 1440)}
            </button>
          ))}
        </div>
        <span className="zone">{s.timezone}</span>
        {result && (
          <div className="segmented">
            <button
              aria-pressed={before}
              onClick={() => {
                setTrace(undefined);
                setBefore(true);
              }}
            >
              Before
            </button>
            <button
              aria-pressed={!before && !current}
              onClick={() => {
                setTrace(undefined);
                setBefore(false);
              }}
            >
              {onLock ? 'Proposed' : 'Applied'}
            </button>
            {!!result.changes.length && (
              <button aria-pressed={!!current} onClick={() => focusChange(0)}>
                Trace moves
              </button>
            )}
          </div>
        )}
      </div>
      {current && result && trace !== undefined && (
        <div className="trace-info" role="status">
          <span className="move-number">
            {trace + 1} / {result.changes.length}
          </span>
          <div>
            <strong>
              {keyFor(s, current.jobId)} ·{' '}
              {current.fields.includes('equipmentId')
                ? equipmentName(s, current.before.equipmentId) +
                  ' → ' +
                  equipmentName(s, current.after.equipmentId) +
                  ' · '
                : ''}
              {current.fields.includes('operatorId')
                ? personName(s, current.before.operatorId) +
                  ' → ' +
                  personName(s, current.after.operatorId) +
                  ' · '
                : ''}
              {timeLabel(s, current.before.start, true)}
              {current.fields.includes('start')
                ? ' → ' +
                  timeLabel(
                    s,
                    current.after.start,
                    dayLabel(s, current.before.start) !== dayLabel(s, current.after.start),
                  )
                : ''}
            </strong>
            <p>{explainMove(s, sc, result, current.jobId)?.text}</p>
          </div>
          <div className="step-controls">
            <button
              className="icon-button back"
              aria-label="Previous move"
              disabled={trace === 0}
              onClick={() => focusChange(trace - 1)}
            >
              <Icon name="arrow" size={18} />
            </button>
            {trace + 1 < result.changes.length ? (
              <button className="text-button" onClick={() => focusChange(trace + 1)}>
                Next move
                <Icon name="arrow" size={16} />
              </button>
            ) : (
              <button className="text-button" onClick={() => setTrace(undefined)}>
                All changes
                <Icon name="check" size={16} />
              </button>
            )}
          </div>
        </div>
      )}
      <div
        ref={sheet}
        className="timeline-scroll"
        tabIndex={0}
        role="region"
        aria-label="Test bookings by equipment and time"
      >
        <div className={'timeline' + (current ? ' tracing' : '')}>
          {current && isShift && <MovePath key={current.jobId} identity={current.jobId} />}
          <div className="resource-name axis-label">Equipment</div>
          <div className="time-axis">
            {ticks.map((m) => (
              <span key={m} style={{ left: left(m) }}>
                {timeLabel(s, m)}
              </span>
            ))}
          </div>
          {s.equipment.map((e) => {
            const outages = [...e.downtime, ...sc.outages.filter((o) => o.equipmentId === e.id)].filter(
              (o) => o.start < end && o.end > start,
            );
            const items = assignments
              .filter((a) => a.equipmentId === e.id && a.start < end && a.start + job(a).duration > start)
              .sort((a, b) => a.start - b.start);
            const until: number[] = [];
            const rows = items.map((a) => {
              let n = until.findIndex((m) => m <= a.start);
              if (n < 0) n = until.length;
              until[n] = a.start + job(a).duration;
              return n;
            });
            return (
              <React.Fragment key={e.id}>
                <div className={'resource-name' + (outages.length ? ' offline' : '')}>
                  <EquipmentGlyph kind={e.kind} />
                  <div>
                    <strong>{e.name}</strong>
                    <small>{outages.length ? 'Downtime' : e.kind}</small>
                  </div>
                </div>
                <div className="lane" style={{ height: Math.max(1, until.length) * 68 + 7 }}>
                  {e.availability
                    .filter((w) => w.start < end && w.end > start)
                    .map((w, i) => (
                      <div key={'avail' + i} className="available" style={position(w.start, w.end)} />
                    ))}
                  {ticks.slice(1, -1).map((m) => (
                    <i className="tick" key={m} style={{ left: left(m) }} />
                  ))}
                  {outages.map((o, i) => (
                    <div
                      key={i}
                      className="outage-block"
                      style={position(o.start, o.end)}
                      title={range(s, o.start, o.end)}
                    >
                      <span>Offline</span>
                    </div>
                  ))}
                  {isShift &&
                    current &&
                    current.before.equipmentId === e.id &&
                    current.before.start >= start &&
                    current.before.start < end && (
                      <div
                        className="trace-origin"
                        aria-hidden="true"
                        style={position(
                          current.before.start,
                          current.before.start + job(current.before).duration,
                        )}
                      >
                        <strong>{keyFor(s, current.jobId)}</strong>Original
                      </div>
                    )}
                  {items.map((a, i) => {
                    const j = job(a);
                    const exposed =
                      !isAfter &&
                      outages.some((o) => overlaps(o, { start: a.start, end: a.start + j.duration }));
                    const moved = isAfter && !sameAssignment(j.baseline, a);
                    const locked = j.frozen || sc.frozenJobIds.includes(j.id);
                    const name = titleFor(j).split(' · ').at(-1) ?? titleFor(j);
                    const title = [
                      j.issueKey,
                      titleFor(j),
                      timeLabel(s, a.start) + '–' + timeLabel(s, a.start + j.duration),
                      personName(s, a.operatorId),
                      exposed ? 'Blocked' : moved ? 'Changed' : 'Scheduled',
                      locked ? 'Locked' : '',
                    ]
                      .join(' · ')
                      .replace(/ · $/, '');
                    return (
                      <button
                        key={j.id}
                        className={
                          'ticket' +
                          (j.id === current?.jobId ? ' trace-target' : '') +
                          (exposed ? ' conflict' : moved ? ' moved' : '')
                        }
                        style={{ ...position(a.start, a.start + j.duration), top: 9 + rows[i] * 68 }}
                        aria-label={title}
                        aria-pressed={selectedJob === j.id}
                        onClick={() => {
                          setTrace(undefined);
                          onInspect(j.id === selectedJob ? undefined : j.id);
                        }}
                      >
                        <strong>
                          {locked && <Icon name="lock" size={12} />}
                          {exposed && <Icon name="alert" size={12} />}
                          {moved && <Icon name="arrow" size={12} />}
                          {j.issueKey}
                        </strong>
                        <small>{name}</small>
                      </button>
                    );
                  })}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>
      {current ? (
        <p className="trace-note">
          Showing one change. Select {onLock ? 'Proposed' : 'Applied'} to see the full schedule.
        </p>
      ) : inspected && at ? (
        <div className="inspection">
          <div>
            <div className="inline">
              <IssueLink client={client} issueKey={inspected.issueKey} />
              <strong>{titleFor(inspected)}</strong>
            </div>
            <p>
              {range(s, at.start, at.start + inspected.duration)} · {equipmentName(s, at.equipmentId)} ·{' '}
              {personName(s, at.operatorId)}
            </p>
            <p>
              {inspected.deadlineType === 'hard' ? 'Must finish by ' : 'Target finish '}
              {timeLabel(s, inspected.deadline, true)}
              {inspected.dependencies.length
                ? ' · Requires ' + inspected.dependencies.map((id) => keyFor(s, id)).join(', ')
                : ''}
            </p>
          </div>
          {onLock && (
            <Lock
              held={scopeLocks?.includes(inspected.id)}
              j={inspected}
              sc={sc}
              onLock={onLock}
              busy={busy}
            />
          )}
          <button className="icon-button" onClick={() => onInspect()} aria-label="Close test details">
            <Icon name="close" size={17} />
          </button>
        </div>
      ) : (
        <div className="legend">
          <span>
            <i />
            Scheduled
          </span>
          {isAfter && (
            <span>
              <i className="blue" />
              Changed
            </span>
          )}
          <span>
            <i className="hatch" />
            Downtime
          </span>
          <small>
            {onLock ? 'Select a test to inspect or lock it' : 'Read-only · Select a test to inspect it'}
          </small>
        </div>
      )}
    </section>
  );
}

export function TestList({
  s,
  sc,
  scopeLocks,
  result,
  client,
  onLock,
  busy,
}: Props & { onLock: (id: string) => void }) {
  return (
    <details className="more test-list">
      <summary>All {pluralTests(s.jobs.length)} &amp; locks</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Test</th>
              <th>{result ? 'Proposed booking' : 'Current booking'}</th>
              <th>Finish by</th>
              <th>Assignment</th>
            </tr>
          </thead>
          <tbody>
            {s.jobs.map((j) => {
              const a = result?.assignments.find((a) => a.jobId === j.id) ?? j.baseline;
              return (
                <tr key={j.id}>
                  <td>
                    <IssueLink client={client} issueKey={j.issueKey} /> {titleFor(j)}
                    {j.dependencies.length > 0 && (
                      <small>After {j.dependencies.map((id) => keyFor(s, id)).join(', ')}</small>
                    )}
                  </td>
                  <td>
                    {range(s, a.start, a.start + j.duration)}
                    <small>
                      {equipmentName(s, a.equipmentId)} · {personName(s, a.operatorId)}
                    </small>
                  </td>
                  <td>
                    {timeLabel(s, j.deadline, true)}
                    <small>{j.deadlineType === 'hard' ? 'Required' : 'Target'}</small>
                  </td>
                  <td>
                    <Lock held={scopeLocks?.includes(j.id)} j={j} sc={sc} onLock={onLock} busy={busy} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
function pluralTests(n: number) {
  return n + ' test' + (n === 1 ? '' : 's');
}
