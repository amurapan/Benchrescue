import { type Snapshot, type Scenario, type Assignment, type Finding, assignmentSchema } from './model';

/** Independent of search: intentionally re-evaluates every constraint from source records. */
export function validatePlan(
  s: Snapshot,
  sc: Scenario,
  raw: unknown,
): { valid: boolean; findings: Finding[] } {
  const findings: Finding[] = [];
  const add = (code: string, message: string, jobIds: string[], resourceIds?: string[]) =>
    findings.push({ code, message, jobIds, resourceIds });
  if (!Array.isArray(raw))
    return {
      valid: false,
      findings: [{ code: 'INVALID_ASSIGNMENTS', message: 'Assignments must be an array.', jobIds: [] }],
    };
  const assignments: Assignment[] = [];
  for (const item of raw) {
    const p = assignmentSchema.safeParse(item);
    if (!p.success) add('INVALID_ASSIGNMENT', 'Malformed assignment.', []);
    else assignments.push(p.data);
  }
  const byId = new Map(assignments.map((a) => [a.jobId, a]));
  if (byId.size !== assignments.length) add('DUPLICATE_ASSIGNMENT', 'A test has multiple assignments.', []);
  for (const a of assignments)
    if (!s.jobs.some((j) => j.id === a.jobId))
      add('UNKNOWN_JOB', 'Assignment refers to an unknown test.', [a.jobId]);
  for (const j of s.jobs) {
    const a = byId.get(j.id);
    if (!a) {
      add('MISSING_JOB', 'Test has no assignment.', [j.id]);
      continue;
    }
    const end = a.start + j.duration,
      e = s.equipment.find((x) => x.id === a.equipmentId),
      o = s.operators.find((x) => x.id === a.operatorId);
    if (a.start % s.slotMinutes || a.start < j.release || end > s.horizonMinutes)
      add('START_WINDOW', 'Test is outside its allowed planning window or grid.', [j.id]);
    if (j.deadlineType === 'hard' && end > j.deadline)
      add('HARD_DEADLINE', 'A required deadline is missed.', [j.id]);
    if (!e || !j.equipmentIds.includes(e.id))
      add('INCOMPATIBLE_EQUIPMENT', 'Equipment is not qualified for this test.', [j.id], [a.equipmentId]);
    if (e) {
      if (!e.availability.some((w) => a.start >= w.start && end <= w.end))
        add('EQUIPMENT_UNAVAILABLE', 'Test does not fit equipment availability.', [j.id], [e.id]);
      if (e.calibrationUntil !== undefined && end > e.calibrationUntil)
        add('CALIBRATION_EXPIRED', 'Equipment calibration expires before test completion.', [j.id], [e.id]);
      if (
        [...e.downtime, ...sc.outages.filter((x) => x.equipmentId === e.id)].some(
          (w) => a.start < w.end && w.start < end,
        )
      )
        add('EQUIPMENT_OUTAGE', 'Test overlaps equipment downtime.', [j.id], [e.id]);
    }
    if (!o) add('UNKNOWN_OPERATOR', 'Operator is absent from the catalog.', [j.id]);
    if (o) {
      if (!o.availability.some((w) => a.start >= w.start && end <= w.end))
        add('OPERATOR_UNAVAILABLE', 'Test does not fit operator availability.', [j.id], [o.id]);
      if (!j.requiredSkills.every((skill) => o.skills.some((k) => k.name === skill && k.validUntil >= end)))
        add('MISSING_QUALIFICATION', 'Operator lacks a valid qualification at completion.', [j.id], [o.id]);
    }
    if (
      (j.frozen || sc.frozenJobIds.includes(j.id)) &&
      (a.start !== j.baseline.start ||
        a.equipmentId !== j.baseline.equipmentId ||
        a.operatorId !== j.baseline.operatorId)
    )
      add('FROZEN_ASSIGNMENT', 'A locked assignment was changed.', [j.id]);
    for (const d of j.dependencies) {
      const p = byId.get(d),
        pj = s.jobs.find((x) => x.id === d);
      if (p && pj && p.start + pj.duration > a.start)
        add('PRECEDENCE', 'A prerequisite finishes after this test starts.', [d, j.id]);
    }
  }
  for (let i = 0; i < assignments.length; i++)
    for (let k = i + 1; k < assignments.length; k++) {
      const a = assignments[i],
        b = assignments[k],
        ja = s.jobs.find((j) => j.id === a.jobId),
        jb = s.jobs.find((j) => j.id === b.jobId);
      if (!ja || !jb) continue;
      if (a.start < b.start + jb.duration && b.start < a.start + ja.duration) {
        if (a.equipmentId === b.equipmentId)
          add(
            'EQUIPMENT_COLLISION',
            'Two tests use the same equipment at the same time.',
            [a.jobId, b.jobId],
            [a.equipmentId],
          );
        if (a.operatorId === b.operatorId)
          add(
            'OPERATOR_COLLISION',
            'Two tests need the same operator at the same time.',
            [a.jobId, b.jobId],
            [a.operatorId],
          );
      }
    }
  return { valid: findings.length === 0, findings };
}
