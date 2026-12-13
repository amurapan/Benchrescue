/**
 * Sensitivity check on one synthetic pre-shift schedule.
 * Run with: npx tsx scripts/outage-study.ts
 * Compare the exact same solver, fixture and budget under three lock policies:
 * direct collisions, collisions plus the transitive dependency chain, and all
 * bookings. The two restricted modes can still change time, device or operator.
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
const budget = { maxMs: 5000, maxNodes: 200000 };
const durations = [30, 60, 120, 180];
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
  const result = solve(s, sc, budget);
  // A partial search would not establish the comparison. Refuse to publish it.
  assert(result.stats.complete && ['OPTIMAL', 'INFEASIBLE'].includes(result.status));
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
  const chain = inspect({
    ...full,
    frozenJobIds: restricted.frozenJobIds.filter((id) => !impact.downstream.includes(id)),
  });
  const flexible = inspect(full);
  assert(!limited.found || chain.found);
  assert(!chain.found || flexible.found);
  if (chain.found) {
    assert(chain.changes.every((c) => [...direct, ...impact.downstream].map(key).includes(c.test)));
    assert(chain.changeCount! >= flexible.changeCount!);
  }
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
          : chain.found
            ? 'dependency-sufficient'
            : 'wider-change-required';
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
    chain,
    flexible,
  };
}
const enumerate = (lengths: number[]) =>
  s.equipment.flatMap((e) =>
    e.availability.flatMap((w) =>
      lengths.flatMap((duration) => {
        const rows = [];
        for (let t = w.start; t + duration <= w.end; t += s.slotMinutes)
          rows.push(testWindow(e.id, t, duration));
        return rows;
      }),
    ),
  );
// Case numbers are public URLs. Keep all original 60-, 120- and 180-minute cases at 1–234.
const cases = [...enumerate(durations.slice(1)), ...enumerate([durations[0]])];
assert.equal(cases.length, 330);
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
assert.equal(first.chain.status, 'INFEASIBLE');
assert.deepEqual(counts, {
  'direct-sufficient': 72,
  infeasible: 8,
  unaffected: 232,
  'wider-change-required': 18,
});
const policyNames = ['limited', 'chain', 'flexible'] as const;
const affected = cases.filter((c) => c.direct.length > 0);
const wider = cases.filter((c) => c.outcome === 'wider-change-required');
assert.equal(affected.length, 98);
assert(
  wider.every(
    (c) =>
      c.direct.length === 1 &&
      c.flexible.changes.some((d) => ![...c.direct, ...c.dependent].includes(d.test)),
  ),
);
const summary = {
  total: cases.length,
  overlapsOriginalBooking: affected.length,
  recoveredOverlaps: Object.fromEntries(
    policyNames.map((p) => [p, affected.filter((c) => c[p].found).length]),
  ),
  additionalByBlockedTest: distribution(wider.map((c) => c.direct[0])),
  additionalByDevice: distribution(wider.map((c) => c.equipmentId)),
  counts,
  limited: distribution(cases.map((c) => c.limited.status)),
  chain: distribution(cases.map((c) => c.chain.status)),
  flexible: distribution(cases.map((c) => c.flexible.status)),
  byEquipment: s.equipment.map((e) => ({
    id: e.id,
    name: e.name,
    counts: distribution(cases.filter((c) => c.equipmentId === e.id).map((c) => c.outcome)),
  })),
};
const report = {
  schemaVersion: 2,
  budget,
  durations,
  runtime: process.version,
  synthetic: true,
  fixture: 'src/fixtures/sample.ts • sampleSnapshot()',
  dateOrigin: s.startsAt,
  timezone: s.timezone,
  gridMinutes: s.slotMinutes,
  method:
    'Every 30-, 60-, 120- or 180-minute outage fitting one shift, starting on a 30-minute boundary. Each run starts from the same eight assignments before the shift. The solver, hard constraints and least-disruption objective stay fixed. Only the extra locks change.',
  policies: {
    limited: 'Only tests overlapping downtime on the failed device can change.',
    chain: 'Directly blocked tests and all their transitive successors can change.',
    flexible: 'All unlocked bookings can change. Minimize changed assignments after deadline checks.',
  },
  scope:
    'One synthetic fixture. Intervals overlap and are not independent or sampled by failure frequency. No comparison with staff, commercial software, customer savings or Forge latency. Case IDs are one-based array positions. The first 234 are stable.',
  baseline: original.map(detail),
  input: s,
  summary,
  cases,
};
writeFileSync(reportPath + '.json', JSON.stringify(report, null, 2) + '\n');
const rows = [
  'equipment,day,start,end,durationMinutes,directKeys,dependentKeys,restrictedStatus,flexibleStatus,flexibleChangedCount,changedKeys,outcome,caseId,withDependenciesStatus,withDependenciesChangedCount,withDependenciesChangedKeys,restrictedChangedCount',
  ...cases.map((c, i) =>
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
      i + 1,
      c.chain.status,
      c.chain.changeCount,
      c.chain.changes.map((d) => d.test).join(' '),
      c.limited.changeCount,
    ].join(','),
  ),
];
writeFileSync(reportPath + '.csv', rows.join('\n') + '\n');
console.log(JSON.stringify(summary, null, 2));
