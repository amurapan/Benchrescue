import { expect, it } from 'vitest';
import { sampleOutage, sampleSnapshot } from '../src/fixtures/sample';
import { alternativeChecks, explainMove, exposure } from '../src/core/explain';
import { solve } from '../src/core/solver';
import { toolPresentation } from '../src/service/tool-presentation';

it('distinguishes the blocked test, its successor and the displaced test without conflating those sets', () => {
  const s = sampleSnapshot(),
    sc = sampleOutage(),
    r = solve(s, sc);
  expect(exposure(s, sc, r)).toEqual({
    directlyBlocked: ['BR-101'],
    dependentTests: ['BR-103'],
    changedAssignments: ['BR-101', 'BR-102'],
  });
  expect(explainMove(s, sc, r, 'thermal-a')?.code).toBe('EQUIPMENT_OUTAGE');
  expect(explainMove(s, sc, r, 'thermal-b')).toEqual({
    code: 'EQUIPMENT_COLLISION',
    text: 'BR-101 uses Thermal chamber B at that time.',
  });
  expect(explainMove(s, sc, r, 'electrical-a')).toBeNull();
});
it('independently checks a quick equipment swap, including inputs other than the sample', () => {
  const s = sampleSnapshot(),
    sc = sampleOutage(),
    first = s.jobs[0];
  expect(alternativeChecks(s, sc, first)[0].explanations).toContain(
    'BR-102 uses Thermal chamber B at that time.',
  );
  s.jobs[1].baseline.start = 120;
  expect(alternativeChecks(s, sc, first)[0].findings).toEqual([]);
  sc.frozenJobIds = [first.id];
  expect(alternativeChecks(s, sc, first)[0].findings.map((f) => f.code)).toContain('FROZEN_ASSIGNMENT');
  const result = solve(s, sc);
  expect(exposure(s, sc, result).changedAssignments).toBeNull();
  expect(explainMove(s, sc, result, first.id)).toBeNull();
});
it('provides precomputed exposure to tools for the electrical outage', () => {
  const s = sampleSnapshot(),
    sc = sampleOutage();
  sc.outages = [{ equipmentId: 'electrical', start: 60, end: 120 }];
  const r = solve(s, sc);
  expect(toolPresentation(s, r, sc).impact).toEqual({
    directlyBlocked: ['BR-103'],
    dependentTests: [],
    changedAssignments: ['BR-103', 'BR-105'],
  });
});
