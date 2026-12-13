import type { Assignment, Finding, Scenario, Snapshot, SolveResult, Job } from './model';
import { outageImpact } from './solver';
import { validatePlan } from './validate';

export const keyFor = (s: Snapshot, id: string) => s.jobs.find((j) => j.id === id)?.issueKey ?? id;
export const equipmentName = (s: Snapshot, id: string) => s.equipment.find((e) => e.id === id)?.name ?? id;
export const personName = (s: Snapshot, id: string) => s.operators.find((o) => o.id === id)?.name ?? id;

// Both the visual inspector and the agents use the same three independent sets.
export function exposure(s: Snapshot, sc: Scenario, result?: SolveResult) {
  const { direct, downstream } = outageImpact(s, sc);
  const keys = (ids: string[]) => ids.map((id) => keyFor(s, id));
  const changed = result?.validation?.valid ? keys(result.changes.map((c) => c.jobId)) : null;
  return { directlyBlocked: keys(direct), dependentTests: keys(downstream), changedAssignments: changed };
}

function findingsFor(s: Snapshot, sc: Scenario, assignments: Assignment[], replacement: Assignment) {
  return validatePlan(
    s,
    sc,
    assignments.map((a) => (a.jobId === replacement.jobId ? replacement : a)),
  ).findings.filter((f) => f.jobIds.includes(replacement.jobId));
}

export function describeConflict(s: Snapshot, id: string, finding: Finding) {
  const other = finding.jobIds.find((x) => x !== id);
  const resource = finding.resourceIds?.[0] ?? '';
  if (other && finding.code === 'EQUIPMENT_COLLISION')
    return keyFor(s, other) + ' uses ' + equipmentName(s, resource) + ' at that time.';
  if (other && finding.code === 'OPERATOR_COLLISION')
    return personName(s, resource) + ' is assigned to ' + keyFor(s, other) + ' at that time.';
  if (finding.code === 'EQUIPMENT_OUTAGE')
    return equipmentName(s, resource) + ' is offline during the original booking.';
  if (finding.code === 'PRECEDENCE')
    return keyFor(s, finding.jobIds[0]) + ' would finish after ' + keyFor(s, finding.jobIds[1]) + ' starts.';
  return finding.message;
}

// A "simple swap" keeps the original operator, time and every other baseline booking.
// It only tests restrictions involving THIS job, so a passing swap is not a complete solution.
export function alternativeChecks(s: Snapshot, sc: Scenario, j: Job) {
  return j.equipmentIds
    .filter((id) => id !== j.baseline.equipmentId)
    .map((equipmentId) => {
      const findings = findingsFor(
        s,
        sc,
        s.jobs.map((job) => job.baseline),
        { ...j.baseline, equipmentId },
      );
      return { equipmentId, findings, explanations: findings.map((f) => describeConflict(s, j.id, f)) };
    });
}

// Replay the proposed schedule with one change reverted. This is a checkable explanation,
// not a claim that the change is mandatory across all possible schedules.
export function explainMove(s: Snapshot, sc: Scenario, result: SolveResult, jobId: string) {
  const change = result.changes.find((c) => c.jobId === jobId);
  if (!change || !result.validation?.valid) return null;
  const findings = findingsFor(s, sc, result.assignments, change.before);
  const reason = findings[0];
  if (reason) return { code: reason.code, text: describeConflict(s, jobId, reason) };
  const job = s.jobs.find((j) => j.id === jobId)!;
  if (
    job.deadlineType === 'target' &&
    change.before.start + job.duration > job.deadline &&
    change.shiftMinutes < 0
  )
    return { code: 'TARGET', text: 'The earlier start reduces lateness against this test’s target.' };
  return {
    code: 'PREFERENCE',
    text:
      change.shiftMinutes < 0
        ? 'This test can finish earlier. Its original slot also passes the checks.'
        : 'This is a scheduling preference. The original slot also passes the checks.',
  };
}
