import { it, expect } from 'vitest';
import { sampleOutage, sampleSnapshot } from '../src/fixtures/sample';
import { scopeScenario } from '../src/core/scope';
import { outageImpact } from '../src/core/solver';
import { solve } from '../src/core/solver';

it('limits movable assignments to blocked tests and protects explicit locks', () => {
  const s = sampleSnapshot(),
    draft = sampleOutage();
  const direct = scopeScenario(s, draft, 'direct');
  expect(outageImpact(s, direct).direct).toEqual(['thermal-a']);
  expect(direct.frozenJobIds).toEqual(s.jobs.filter((j) => j.id !== 'thermal-a').map((j) => j.id));
  expect(solve(s, direct).status).toBe('INFEASIBLE');
  const chain = scopeScenario(s, draft, 'chain');
  expect(chain.frozenJobIds).toEqual(
    s.jobs.filter((j) => !['thermal-a', 'electrical-a'].includes(j.id)).map((j) => j.id),
  );
  expect(solve(s, chain).status).toBe('INFEASIBLE');
  const full = scopeScenario(s, draft, 'all');
  expect(full).toBe(draft);
  expect(solve(s, full).changes.map((c) => c.jobId)).toEqual(['thermal-a', 'thermal-b']);
});
it('does not overwrite manual commitments when widening a policy', () => {
  const s = sampleSnapshot(),
    draft = sampleOutage();
  draft.frozenJobIds = ['thermal-b'];
  const direct = scopeScenario(s, draft, 'direct');
  const broad = scopeScenario(s, draft, 'all');
  expect(direct.frozenJobIds).toContain('thermal-b');
  expect(broad).toBe(draft);
  expect(draft.frozenJobIds).toEqual(['thermal-b']);
  expect(solve(s, broad).status).toBe('INFEASIBLE');
});
it('adds only the dependency closure when a blocked job is rescheduled', () => {
  const s = sampleSnapshot(),
    draft = sampleOutage();
  draft.outages = [{ equipmentId: 'electrical', start: 60, end: 120 }];
  const direct = scopeScenario(s, draft, 'direct');
  const chain = scopeScenario(s, draft, 'chain');
  expect(outageImpact(s, direct).direct).toEqual(['electrical-a']);
  expect(outageImpact(s, direct).downstream).toEqual([]);
  expect(direct.frozenJobIds).toHaveLength(7);
  expect(chain.frozenJobIds).toHaveLength(7);
  expect(solve(s, direct).status).toBe('INFEASIBLE');
  expect(solve(s, chain).status).toBe('INFEASIBLE');
  expect(solve(s, scopeScenario(s, draft, 'all')).metrics?.changed).toBe(2);
});
