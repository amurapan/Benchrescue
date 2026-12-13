import { writeFileSync } from 'node:fs';
import { sampleSnapshot, sampleOutage } from '../src/fixtures/sample';
import { emptyScenario } from '../src/core/model';
import { solve } from '../src/core/solver';

const s = sampleSnapshot(),
  blocked = sampleOutage();
blocked.outages.push({ equipmentId: 'chamber-b', start: 0, end: 60 });
const extended = sampleSnapshot();
for (let i = 0; i < 4; i++) {
  const id = `extra-thermal-${i}`;
  extended.jobs.push({
    ...structuredClone(extended.jobs[1]),
    id,
    issueKey: `BR-${109 + i}`,
    summary: `Synthetic additional thermal test ${i + 1}`,
    duration: 30,
    release: 1620,
    deadline: 1920,
    baseline: { jobId: id, start: 1680 + i * 60, equipmentId: 'chamber-b', operatorId: 'owen' },
  });
}
const scenarios = [
  { name: 'Unchanged baseline', input: s, scenario: emptyScenario() },
  { name: 'One chamber outage / least disruption', input: s, scenario: sampleOutage() },
  {
    name: 'One chamber outage / earlier completion',
    input: s,
    scenario: { ...sampleOutage(), objective: 'earliest-finish' as const },
  },
  { name: 'Both chambers unavailable at required deadline', input: s, scenario: blocked },
  { name: 'Frozen affected test', input: s, scenario: { ...sampleOutage(), frozenJobIds: ['thermal-a'] } },
  { name: 'Twelve tests / least disruption', input: extended, scenario: sampleOutage() },
  {
    name: 'Twelve tests / earlier completion',
    input: extended,
    scenario: { ...sampleOutage(), objective: 'earliest-finish' as const },
  },
];
const results = scenarios.map((c) => {
  const samples = Array.from({ length: 10 }, () => solve(c.input, c.scenario));
  const times = samples.map((r) => r.stats.elapsedMs).sort((a, b) => a - b),
    r = samples[9];
  return {
    name: c.name,
    tests: c.input.jobs.length,
    statusCounts: samples.reduce<Record<string, number>>((counts, item) => {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
      return counts;
    }, {}),
    status: r.status,
    nodes: r.stats.nodes,
    candidateCount: r.stats.candidateCount,
    medianMs: (times[4] + times[5]) / 2,
    maxMs: times[9],
    metrics: r.metrics,
    independentlyValid: r.validation?.valid ?? null,
    allReturnedPlansValid: samples.every(
      (item) => !['OPTIMAL', 'FEASIBLE'].includes(item.status) || item.validation?.valid === true,
    ),
    stopReasons: [
      ...new Set(samples.flatMap((item) => (item.stats.stopReason ? [item.stats.stopReason] : []))),
    ],
  };
});
const report = {
  generatedAt: new Date().toISOString(),
  runtime: process.version,
  platform: process.platform + '/' + process.arch,
  synthetic: true,
  repetitions: 10,
  disclaimer:
    'Local machine measurements on synthetic eight- and twelve-test, two-day fixtures, with the default 1200 ms / 200000-node search budget. Not Forge latency or measured customer savings. Status counts include every repetition; per-scenario nodes, metrics and status describe the last repetition. FEASIBLE is not an optimality proof. Separate oracle tests check correctness on small instances.',
  results,
};
writeFileSync('docs/benchmark.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
