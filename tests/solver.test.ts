import { describe, expect, it } from 'vitest';
import { sampleSnapshot, sampleOutage } from '../src/fixtures/sample';
import { emptyScenario } from '../src/core/model';
import { solve, outageImpact } from '../src/core/solver';
import { validatePlan } from '../src/core/validate';

describe('recovery planning', () => {
  it('preserves a valid baseline without manufacturing changes', () => {
    const s = sampleSnapshot(),
      r = solve(s, emptyScenario());
    expect(r.status).toBe('OPTIMAL');
    expect(r.changes).toEqual([]);
    expect(r.validation?.valid).toBe(true);
  });
  it('recovers an urgent outage with two minimal changes and every deadline preserved', () => {
    const s = sampleSnapshot(),
      r = solve(s, sampleOutage());
    expect(r.status).toBe('OPTIMAL');
    expect(r.metrics?.changed).toBe(2);
    expect(r.metrics?.lateJobs).toBe(0);
    expect(r.assignments.find((a) => a.jobId === 'thermal-a')?.equipmentId).toBe('chamber-b');
    expect(validatePlan(s, sampleOutage(), r.assignments).valid).toBe(true);
  });
  it('distinguishes a proved incompatible deadline from a search timeout', () => {
    const s = sampleSnapshot(),
      sc = sampleOutage();
    sc.outages.push({ equipmentId: 'chamber-b', start: 0, end: 60 });
    expect(solve(s, sc).status).toBe('INFEASIBLE');
    const timeout = solve(s, sampleOutage(), { maxNodes: 0 });
    expect(timeout.status).toBe('TIMEOUT');
    expect(timeout.stats.complete).toBe(false);
  });
  it('makes locking an affected assignment a real constraint', () => {
    const sc = sampleOutage();
    sc.frozenJobIds = ['thermal-a'];
    expect(solve(sampleSnapshot(), sc).status).toBe('INFEASIBLE');
  });
  it('proves a shared-capacity conflict even when every test has individual candidates', () => {
    const s = sampleSnapshot();
    s.jobs = s.jobs.slice(0, 2).map((j) => ({ ...j, deadline: 60, equipmentIds: ['chamber-a'] }));
    const result = solve(s, emptyScenario());
    expect(result.status).toBe('INFEASIBLE');
    expect(result.stats.candidateCount).toBeGreaterThan(0);
    expect(result.stats.nodes).toBeGreaterThan(0);
    expect(result.findings.map((f) => f.code)).toContain('GLOBAL_CONFLICT');
  });
  it('rejects cycles, unknown references, and missing input instead of guessing', () => {
    const s = sampleSnapshot();
    s.jobs[0].dependencies = ['electrical-a'];
    expect(solve(s, sampleOutage()).status).toBe('INVALID_INPUT');
    s.jobs[0].dependencies = ['absent'];
    expect(solve(s, sampleOutage()).status).toBe('INVALID_INPUT');
    expect(solve({}, sampleOutage()).status).toBe('INVALID_INPUT');
  });
  it('rejects an independently corrupted result including frozen assignments and collisions', () => {
    const s = sampleSnapshot(),
      r = solve(s, sampleOutage());
    r.assignments[0].equipmentId = 'chamber-a';
    expect(validatePlan(s, sampleOutage(), r.assignments).findings.map((f) => f.code)).toContain(
      'EQUIPMENT_OUTAGE',
    );
    const baseline = s.jobs.map((j) => ({ ...j.baseline }));
    baseline[1].operatorId = baseline[0].operatorId;
    expect(validatePlan(s, emptyScenario(), baseline).findings.map((f) => f.code)).toContain(
      'OPERATOR_COLLISION',
    );
    expect(validatePlan(s, emptyScenario(), [...baseline, baseline[0]]).valid).toBe(false);
  });
  it('treats adjacent intervals as non-overlapping', () => {
    const s = sampleSnapshot();
    expect(
      validatePlan(
        s,
        emptyScenario(),
        s.jobs.map((j) => j.baseline),
      ).valid,
    ).toBe(true);
  });
  it('accounts for calibration and time-limited qualifications', () => {
    const s = sampleSnapshot();
    s.equipment[1].calibrationUntil = 30;
    expect(solve(s, sampleOutage()).status).toBe('INFEASIBLE');
    const q = sampleSnapshot();
    q.operators.forEach((o) => o.skills.forEach((k) => (k.validUntil = 30)));
    expect(solve(q, emptyScenario()).status).toBe('INFEASIBLE');
  });
  it('reports downstream exposure separately from a proved missed deadline', () => {
    const impact = outageImpact(sampleSnapshot(), sampleOutage());
    expect(impact.direct).toEqual(['thermal-a']);
    expect(impact.downstream).toEqual(['electrical-a']);
  });
  it('allows target lateness only when explicitly configured', () => {
    const s = sampleSnapshot(),
      sc = sampleOutage();
    sc.outages.push({ equipmentId: 'chamber-b', start: 0, end: 60 });
    s.jobs[0].deadlineType = 'target';
    const r = solve(s, sc);
    expect(['OPTIMAL', 'FEASIBLE']).toContain(r.status);
    expect(r.metrics!.lateMinutes).toBeGreaterThan(0);
  });
});
