/**
 * Sensitivity check on one synthetic pre-shift schedule.
 * Run with: npx tsx scripts/outage-study.ts
 * The restricted comparison may move every directly blocked job in time and
 * across compatible equipment or operators. It locks all other assignments.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { sampleSnapshot } from '../src/fixtures/sample';
import {
  type Scenario,
  type Assignment,
  sameAssignment,
  overlaps,
  emptyScenario,
  timeLabel,
} from '../src/core/model';
import { solve, outageImpact } from '../src/core/solver';
import { validatePlan } from '../src/core/validate';

const s = sampleSnapshot();
const original = s.jobs.map((j) => j.baseline);
assert(validatePlan(s, emptyScenario(), original).valid);
assert(s.jobs.every((j) => j.deadlineType === 'hard' && !j.frozen));
const durations = [60, 120, 180];
const reportPath = 'docs/evidence/outage-study';
const key = (id: string) => s.jobs.find((j) => j.id === id)!.issueKey;
const date = (start: number) =>
  new Date(Date.parse(s.startsAt) + start * 60000 + 5 * 3600000).toISOString().slice(0, 10);
const detail = (a: Assignment) => ({
  test: key(a.jobId),
  start: a.start,
  equipment: a.equipmentId,
  operator: a.operatorId,
});
const supported = (status: string) => status === 'OPTIMAL' || status === 'FEASIBLE';
function inspect(sc: Scenario) {
  const result = solve(s, sc);
  assert.notEqual(result.status, 'INVALID_INPUT');
  const found = supported(result.status);
  const changed = found
    ? result.assignments.filter(
        (a) =>
          !sameAssignment(
            a,
            original.find((b) => a.jobId === b.jobId)!,
          ),
      )
    : [];
  if (found) {
    assert.equal(result.validation?.valid, true);
    assert(validatePlan(s, sc, result.assignments).valid);
    assert.equal(changed.length, result.changes.length);
    assert.equal(new Set(result.assignments.map((a) => a.jobId)).size, s.jobs.length);
  }
  if (result.status === 'INFEASIBLE') assert.equal(result.stats.complete, true);
  return {
    status: result.status,
    found,
    changeCount: found ? changed.length : null,
    changes: changed.map(detail),
    nodes: result.stats.nodes,
  };
}
function testWindow(equipmentId: string, start: number, duration: number) {
  const stop = start + duration;
  const outage = { equipmentId, start, end: stop };
  const full: Scenario = { ...emptyScenario(), outages: [outage], objective: 'least-disruption' };
  const impact = outageImpact(s, full);
  const direct = s.jobs
    .filter(
      (j) =>
        j.baseline.equipmentId === equipmentId &&
        overlaps(outage, { start: j.baseline.start, end: j.baseline.start + j.duration }),
    )
    .map((j) => j.id);
  assert.deepEqual(impact.direct, direct);
  assert.equal(impact.baselineValidation.valid, direct.length === 0);
  const restricted = { ...full, frozenJobIds: s.jobs.filter((j) => !direct.includes(j.id)).map((j) => j.id) };
  const limited = inspect(restricted);
  const flexible = inspect(full);
  const keys = direct.map(key);
  if (limited.found) {
    assert.equal(limited.changeCount, direct.length);
    assert.notEqual(flexible.status, 'INFEASIBLE');
  }
  if (flexible.found) {
    assert(keys.every((k) => flexible.changes.some((c) => c.test === k)));
    if (limited.status === 'INFEASIBLE') assert(flexible.changes.length > keys.length);
    if (flexible.status === 'OPTIMAL' && limited.found)
      assert.equal(flexible.changeCount, limited.changeCount);
  }
  const outcome =
    direct.length === 0
      ? 'unaffected'
      : flexible.status === 'INFEASIBLE'
        ? 'infeasible'
        : limited.found && flexible.found
          ? 'direct-sufficient'
          : limited.status === 'INFEASIBLE' && flexible.found
            ? 'wider-change-required'
            : 'inconclusive';
  return {
    equipmentId,
    day: date(start),
    start: timeLabel(s, start),
    end: timeLabel(s, stop),
    startOffset: start,
    duration,
    direct: keys,
    dependent: impact.downstream.map(key),
    outcome,
    limited,
    flexible,
  };
}
const cases = s.equipment.flatMap((e) =>
  e.availability.flatMap((w) =>
    durations.flatMap((duration) => {
      const rows = [];
      for (let t = w.start; t + duration <= w.end; t += s.slotMinutes)
        rows.push(testWindow(e.id, t, duration));
      return rows;
    }),
  ),
);
assert.equal(cases.length, 234);
assert.equal(
  new Set(cases.map((c) => [c.equipmentId, c.startOffset, c.duration].join('/'))).size,
  cases.length,
);
const distribution = (values: string[]) =>
  Object.fromEntries([...new Set(values)].sort().map((k) => [k, values.filter((v) => v === k).length]));
const counts = distribution(cases.map((c) => c.outcome));
const first = cases.find((c) => c.equipmentId === 'chamber-a' && c.startOffset === 0 && c.duration === 180)!;
assert.equal(first.outcome, 'wider-change-required');
assert.equal(first.flexible.changes.length, 2);
const summary = {
  total: cases.length,
  overlapsOriginalBooking: cases.filter((c) => c.direct.length > 0).length,
  counts,
  limited: distribution(cases.map((c) => c.limited.status)),
  flexible: distribution(cases.map((c) => c.flexible.status)),
  byEquipment: s.equipment.map((e) => ({
    id: e.id,
    name: e.name,
    counts: distribution(cases.filter((c) => c.equipmentId === e.id).map((c) => c.outcome)),
  })),
};
const report = {
  generatedAt: new Date().toISOString(),
  runtime: process.version,
  synthetic: true,
  fixture: 'src/fixtures/sample.ts • sampleSnapshot()',
  dateOrigin: s.startsAt,
  timezone: s.timezone,
  gridMinutes: s.slotMinutes,
  method:
    'For every device and shift, enumerate 1-, 2- and 3-hour outages fully inside the shift at half-hour starts. Use the original eight-test plan each time, before any work begins. Compare the same least-disruption solver and search budgets with all non-overlapping assignments frozen (limited) and without added locks (flexible). Validate every complete plan. An incomplete search is never counted as proof of impossibility.',
  scope:
    'A controlled comparison of two allowed sets of changes on one synthetic fixture. No operator performance, customer outcomes, frequency of outages or probability of recovery in a real lab is estimated.',
  baseline: original.map(detail),
  input: s,
  summary,
  cases,
};
writeFileSync(reportPath + '.json', JSON.stringify(report, null, 2) + '\n');
const rows = [
  'equipment,day,start,end,durationMinutes,directKeys,dependentKeys,restrictedStatus,flexibleStatus,flexibleChangedCount,changedKeys,outcome',
  ...cases.map((c) =>
    [
      c.equipmentId,
      c.day,
      c.start,
      c.end,
      c.duration,
      c.direct.join(' '),
      c.dependent.join(' '),
      c.limited.status,
      c.flexible.status,
      c.flexible.changeCount,
      c.flexible.changes.map((d) => d.test).join(' '),
      c.outcome,
    ].join(','),
  ),
];
writeFileSync(reportPath + '.csv', rows.join('\n') + '\n');
console.log(JSON.stringify(summary, null, 2));
