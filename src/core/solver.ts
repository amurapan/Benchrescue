import { checkInput } from './input';
import { validatePlan } from './validate';
import {
  type Snapshot,
  type Scenario,
  type Assignment,
  type Job,
  type SolveResult,
  type Objective,
  type Change,
  type Metrics,
  contains,
  overlaps,
  sameAssignment,
} from './model';

export function compareCost(a: Objective, b: Objective): number {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const sum = (a: Objective, b: Objective): Objective => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
export function assignmentCost(j: Job, a: Assignment, mode: Scenario['objective']): Objective {
  const late = Math.max(0, a.start + j.duration - j.deadline),
    changed = +!sameAssignment(j.baseline, a),
    shift = Math.abs(j.baseline.start - a.start),
    finish = a.start + j.duration;
  return mode === 'least-disruption' ? [late, changed, shift, finish] : [late, finish, changed, shift];
}
export function diffPlan(s: Snapshot, assignments: Assignment[]): Change[] {
  return s.jobs.flatMap((j) => {
    const after = assignments.find((a) => a.jobId === j.id);
    if (!after || sameAssignment(j.baseline, after)) return [];
    return [
      {
        jobId: j.id,
        before: { ...j.baseline },
        after: { ...after },
        fields: (['start', 'equipmentId', 'operatorId'] as const).filter((k) => j.baseline[k] !== after[k]),
        shiftMinutes: after.start - j.baseline.start,
      },
    ];
  });
}
export function planMetrics(s: Snapshot, assignments: Assignment[]): Metrics {
  const changes = diffPlan(s, assignments);
  const lateness = assignments.map((a) =>
    Math.max(
      0,
      a.start +
        s.jobs.find((j) => j.id === a.jobId)!.duration -
        s.jobs.find((j) => j.id === a.jobId)!.deadline,
    ),
  );
  return {
    changed: changes.length,
    unchanged: s.jobs.length - changes.length,
    lateJobs: lateness.filter((n) => n > 0).length,
    lateMinutes: lateness.reduce((a, b) => a + b, 0),
    shiftMinutes: changes.reduce((n, d) => n + Math.abs(d.shiftMinutes), 0),
    finish: Math.max(...assignments.map((a) => a.start + s.jobs.find((j) => j.id === a.jobId)!.duration)),
    waitingMinutes: assignments.reduce(
      (n, a) => n + a.start - s.jobs.find((j) => j.id === a.jobId)!.release,
      0,
    ),
  };
}

function domainFor(s: Snapshot, sc: Scenario, j: Job): Assignment[] {
  const frozen = j.frozen || sc.frozenJobIds.includes(j.id),
    values: Assignment[] = [];
  const first = frozen ? j.baseline.start : Math.ceil(j.release / s.slotMinutes) * s.slotMinutes;
  const last = frozen
    ? first
    : Math.min(s.horizonMinutes, j.deadlineType === 'hard' ? j.deadline : s.horizonMinutes) - j.duration;
  for (let start = first; start <= last; start += s.slotMinutes) {
    const end = start + j.duration;
    if (start < j.release || end > s.horizonMinutes || (j.deadlineType === 'hard' && end > j.deadline))
      continue;
    for (const e of s.equipment) {
      if (!j.equipmentIds.includes(e.id) || (frozen && e.id !== j.baseline.equipmentId)) continue;
      if (
        !contains(e.availability, start, end) ||
        (e.calibrationUntil !== undefined && end > e.calibrationUntil)
      )
        continue;
      if (
        [...e.downtime, ...sc.outages.filter((o) => o.equipmentId === e.id)].some((w) =>
          overlaps(w, { start, end }),
        )
      )
        continue;
      for (const o of s.operators) {
        if (frozen && o.id !== j.baseline.operatorId) continue;
        if (
          !contains(o.availability, start, end) ||
          !j.requiredSkills.every((k) => o.skills.some((x) => x.name === k && x.validUntil >= end))
        )
          continue;
        values.push({ jobId: j.id, start, equipmentId: e.id, operatorId: o.id });
      }
    }
  }
  return values.sort(
    (a, b) =>
      compareCost(assignmentCost(j, a, sc.objective), assignmentCost(j, b, sc.objective)) ||
      a.start - b.start ||
      a.equipmentId.localeCompare(b.equipmentId) ||
      a.operatorId.localeCompare(b.operatorId),
  );
}

/** Finite-domain branch-and-bound. Optimality/infeasibility claims are scoped to this explicit time grid. */
export function solve(
  raw: unknown,
  rawScenario: unknown,
  options: { maxMs?: number; maxNodes?: number } = {},
): SolveResult {
  const started = performance.now(),
    input = checkInput(raw, rawScenario);
  const result: SolveResult = {
    status: 'INVALID_INPUT',
    snapshotVersion: input.snapshot?.version ?? 'unknown',
    objective: input.scenario?.objective ?? 'least-disruption',
    assignments: [],
    changes: [],
    metrics: null,
    findings: input.findings,
    validation: null,
    stats: { elapsedMs: 0, nodes: 0, complete: false, candidateCount: 0 },
    model: {
      slotMinutes: input.snapshot?.slotMinutes ?? 0,
      horizonMinutes: input.snapshot?.horizonMinutes ?? 0,
      note: 'Claims apply only to the supplied availability, qualifications, deadlines, horizon and discrete start grid. No real-world safety certification.',
    },
  };
  const finish = () => {
    result.stats.elapsedMs = Math.round((performance.now() - started) * 100) / 100;
    return result;
  };
  if (input.findings.length || !input.snapshot || !input.scenario) return finish();
  const s = input.snapshot,
    sc = input.scenario;
  const domains = new Map(s.jobs.map((j) => [j.id, domainFor(s, sc, j)]));
  result.stats.candidateCount = [...domains.values()].reduce((n, d) => n + d.length, 0);
  for (const j of s.jobs)
    if (!domains.get(j.id)!.length)
      result.findings.push({
        code: 'EMPTY_DOMAIN',
        jobIds: [j.id],
        resourceIds: j.equipmentIds,
        message: `${j.issueKey} has no eligible start, equipment and qualified operator combination${j.frozen || sc.frozenJobIds.includes(j.id) ? ' while its assignment is locked' : ''}. Check its deadline, availability, downtime and qualification validity.`,
      });
  if (result.findings.length) {
    result.status = 'INFEASIBLE';
    result.stats.complete = true;
    return finish();
  }
  const maxMs = Math.max(0, Math.min(options.maxMs ?? 1200, 5000)),
    maxNodes = Math.max(0, Math.min(options.maxNodes ?? 200000, 1000000));
  const assigned = new Map<string, Assignment>(),
    jobs = new Map(s.jobs.map((j) => [j.id, j]));
  let best: Assignment[] | null = null,
    bestCost: Objective | null = null,
    stopped = false;
  function compatible(j: Job, a: Assignment): boolean {
    for (const [otherId, b] of assigned) {
      const other = jobs.get(otherId)!;
      if (j.dependencies.includes(otherId) && b.start + other.duration > a.start) return false;
      if (other.dependencies.includes(j.id) && a.start + j.duration > b.start) return false;
      if (
        (a.equipmentId === b.equipmentId || a.operatorId === b.operatorId) &&
        a.start < b.start + other.duration &&
        b.start < a.start + j.duration
      )
        return false;
    }
    return true;
  }
  function search(cost: Objective) {
    if (stopped) return;
    if (result.stats.nodes >= maxNodes || performance.now() - started >= maxMs) {
      stopped = true;
      result.stats.stopReason =
        result.stats.nodes >= maxNodes ? 'Node budget reached' : 'Time budget reached';
      return;
    }
    result.stats.nodes++;
    if (assigned.size === s.jobs.length) {
      if (!bestCost || compareCost(cost, bestCost) < 0) {
        best = [...assigned.values()].map((a) => ({ ...a }));
        bestCost = cost;
      }
      return;
    }
    let next: Job | undefined,
      choices: Assignment[] = [],
      lower = cost;
    for (const j of s.jobs) {
      if (assigned.has(j.id)) continue;
      const available = domains.get(j.id)!.filter((a) => compatible(j, a));
      if (!available.length) return;
      // Domains are sorted by additive lexicographic cost. Ignoring remaining pairwise conflicts is a valid lower bound.
      lower = sum(lower, assignmentCost(j, available[0], sc.objective));
      if (!next || available.length < choices.length) {
        next = j;
        choices = available;
      }
    }
    if (bestCost && compareCost(lower, bestCost) >= 0) return;
    for (const a of choices) {
      assigned.set(next!.id, a);
      search(sum(cost, assignmentCost(next!, a, sc.objective)));
      assigned.delete(next!.id);
      if (stopped) break;
    }
  }
  search([0, 0, 0, 0]);
  result.stats.complete = !stopped;
  if (best) {
    result.assignments = (best as Assignment[]).sort(
      (a, b) => s.jobs.findIndex((j) => j.id === a.jobId) - s.jobs.findIndex((j) => j.id === b.jobId),
    );
    result.validation = validatePlan(s, sc, result.assignments);
    if (!result.validation.valid)
      throw new Error('Internal solver invariant failed: independent validator rejected the result.');
    result.status = stopped ? 'FEASIBLE' : 'OPTIMAL';
    result.changes = diffPlan(s, result.assignments);
    result.metrics = planMetrics(s, result.assignments);
  } else {
    result.status = stopped ? 'TIMEOUT' : 'INFEASIBLE';
    result.findings.push({
      code: stopped ? 'SEARCH_LIMIT' : 'GLOBAL_CONFLICT',
      jobIds: s.jobs.map((j) => j.id),
      message: stopped
        ? 'Search ended before finding a complete plan. Infeasibility has not been proved. Try fewer tests, a shorter horizon, or more compute time.'
        : 'No complete schedule satisfies all supplied constraints on this start grid. This is a joint conflict, not a proven minimal conflict set. Review shared capacity, prerequisites, locks and deadlines.',
    });
  }
  return finish();
}

export function outageImpact(s: Snapshot, sc: Scenario) {
  const direct = new Set(
    s.jobs
      .filter((j) =>
        sc.outages.some(
          (o) =>
            j.baseline.equipmentId === o.equipmentId &&
            overlaps(o, { start: j.baseline.start, end: j.baseline.start + j.duration }),
        ),
      )
      .map((j) => j.id),
  );
  const downstream = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const j of s.jobs)
      if (
        !direct.has(j.id) &&
        !downstream.has(j.id) &&
        j.dependencies.some((d) => direct.has(d) || downstream.has(d))
      ) {
        downstream.add(j.id);
        changed = true;
      }
  }
  return {
    direct: [...direct],
    downstream: [...downstream],
    baselineValidation: validatePlan(
      s,
      sc,
      s.jobs.map((j) => j.baseline),
    ),
  };
}
