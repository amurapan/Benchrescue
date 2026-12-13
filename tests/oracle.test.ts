import { expect, it } from 'vitest';
import { type Snapshot, type Scenario, type Assignment } from '../src/core/model';
import { solve } from '../src/core/solver';
import { validatePlan } from '../src/core/validate';

// Independent, exhaustive enumeration: no domain generation, pruning, or cost code from the solver.
it('matches a complete brute-force oracle on 40 reproducible small scheduling problems', () => {
  let seed = 20261208;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let trial = 0; trial < 40; trial++) {
    const s: Snapshot = {
      schemaVersion: 1,
      version: 'oracle-' + trial,
      projectKey: 'OR',
      title: 'Oracle test',
      origin: 'sample',
      startsAt: '2026-12-14T00:00:00Z',
      timezone: 'UTC',
      horizonMinutes: 120,
      slotMinutes: 30,
      equipment: ['e1', 'e2'].map((id) => ({
        id,
        name: id,
        kind: 'test',
        availability: [{ start: 0, end: 120 }],
        downtime: [],
        calibrationUntil: rand(2) ? 120 : 90,
      })),
      operators: ['o1', 'o2'].map((id) => ({
        id,
        name: id,
        availability: [{ start: 0, end: 120 }],
        skills: [{ name: 'test', validUntil: rand(2) ? 120 : 90 }],
      })),
      jobs: Array.from({ length: 3 }, (_, i) => ({
        id: 'j' + i,
        issueKey: 'OR-' + (i + 1),
        summary: 'Test ' + i,
        duration: 30,
        release: 0,
        deadline: (rand(4) + 1) * 30,
        deadlineType: rand(3) ? 'hard' : 'target',
        dependencies: i && rand(3) === 0 ? ['j' + (i - 1)] : [],
        equipmentIds: rand(3) ? ['e1', 'e2'] : ['e1'],
        requiredSkills: ['test'],
        frozen: rand(7) === 0,
        baseline: {
          jobId: 'j' + i,
          start: rand(4) * 30,
          equipmentId: rand(2) ? 'e1' : 'e2',
          operatorId: rand(2) ? 'o1' : 'o2',
        },
      })),
    };
    const sc: Scenario = {
      outages: rand(2) ? [{ equipmentId: 'e1', start: 0, end: 30 }] : [],
      frozenJobIds: [],
      objective: trial % 2 ? 'least-disruption' : 'earliest-finish',
    };
    let optimum: number[] | null = null;
    function lex(a: number[], b: number[]) {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
      return 0;
    }
    function score(as: Assignment[]) {
      let late = 0,
        changes = 0,
        shift = 0,
        finish = 0;
      for (const a of as) {
        const j = s.jobs.find((j) => j.id === a.jobId)!;
        late += Math.max(0, a.start + j.duration - j.deadline);
        finish += a.start + j.duration;
        shift += Math.abs(a.start - j.baseline.start);
        if (
          a.start !== j.baseline.start ||
          a.equipmentId !== j.baseline.equipmentId ||
          a.operatorId !== j.baseline.operatorId
        )
          changes++;
      }
      return sc.objective === 'least-disruption'
        ? [late, changes, shift, finish]
        : [late, finish, changes, shift];
    }
    function enumerate(as: Assignment[]) {
      if (as.length === s.jobs.length) {
        if (validatePlan(s, sc, as).valid) {
          const cost = score(as);
          if (!optimum || lex(cost, optimum) < 0) optimum = cost;
        }
        return;
      }
      const j = s.jobs[as.length];
      for (let start = 0; start < 120; start += 30)
        for (const e of s.equipment)
          for (const o of s.operators)
            enumerate([...as, { jobId: j.id, start, equipmentId: e.id, operatorId: o.id }]);
    }
    enumerate([]);
    const actual = solve(s, sc, { maxMs: 5000 });
    expect(actual.status, `trial ${trial}`).toBe(optimum ? 'OPTIMAL' : 'INFEASIBLE');
    if (optimum) expect(score(actual.assignments), `trial ${trial}`).toEqual(optimum);
  }
}, 30000);
