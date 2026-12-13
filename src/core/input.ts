import { snapshotSchema, scenarioSchema, type Snapshot, type Scenario, type Finding } from './model';

export function checkInput(
  raw: unknown,
  rawScenario: unknown,
): { snapshot?: Snapshot; scenario?: Scenario; findings: Finding[] } {
  const parsed = snapshotSchema.safeParse(raw),
    sp = scenarioSchema.safeParse(rawScenario);
  const findings: Finding[] = [];
  if (!parsed.success || !sp.success) {
    for (const p of [parsed, sp])
      if (!p.success)
        for (const e of p.error.issues.slice(0, 12))
          findings.push({ code: 'INVALID_SCHEMA', message: `${e.path.join('.')}: ${e.message}`, jobIds: [] });
    return { findings };
  }
  const s = parsed.data,
    sc = sp.data;
  const add = (code: string, message: string, jobIds: string[] = []) =>
    findings.push({ code, message, jobIds });
  try {
    new Intl.DateTimeFormat('en', { timeZone: s.timezone });
  } catch {
    add('INVALID_TIMEZONE', 'Use a valid IANA time zone.');
  }
  if (Date.parse(s.startsAt) % 60000 !== 0)
    add('INVALID_ORIGIN', 'The planning origin must be aligned to a whole minute.');
  for (const [label, items] of [
    ['jobs', s.jobs],
    ['equipment', s.equipment],
    ['operators', s.operators],
  ] as const) {
    if (new Set(items.map((x) => x.id)).size !== items.length)
      add('DUPLICATE_ID', `Duplicate ID in ${label}.`);
  }
  if (new Set(s.jobs.map((j) => j.issueKey)).size !== s.jobs.length)
    add('DUPLICATE_ISSUE', 'Each Jira issue can represent only one test.');
  for (const j of s.jobs) {
    if (j.baseline.jobId !== j.id)
      add('BASELINE_ID', 'Baseline assignment belongs to a different test.', [j.id]);
    if (j.duration % s.slotMinutes || j.baseline.start % s.slotMinutes)
      add('GRID_ALIGNMENT', 'Durations and baseline starts must align with the planning grid.', [j.id]);
    if (j.deadline > s.horizonMinutes || j.release >= s.horizonMinutes || j.deadline < j.release)
      add('INVALID_WINDOW', 'Release and deadline must be inside the planning horizon and in order.', [j.id]);
    if (
      !s.equipment.some((e) => e.id === j.baseline.equipmentId) ||
      !s.operators.some((o) => o.id === j.baseline.operatorId)
    )
      add('UNKNOWN_BASELINE_RESOURCE', 'Baseline resource is missing from the catalog.', [j.id]);
    if (j.baseline.start + j.duration > s.horizonMinutes)
      add('INVALID_BASELINE', 'Baseline assignment extends beyond the planning horizon.', [j.id]);
    for (const e of j.equipmentIds)
      if (!s.equipment.some((x) => x.id === e)) add('UNKNOWN_EQUIPMENT', `Unknown equipment: ${e}.`, [j.id]);
    for (const d of j.dependencies)
      if (!s.jobs.some((x) => x.id === d)) add('UNKNOWN_DEPENDENCY', `Unknown prerequisite: ${d}.`, [j.id]);
    if (
      new Set(j.dependencies).size !== j.dependencies.length ||
      new Set(j.equipmentIds).size !== j.equipmentIds.length
    )
      add('DUPLICATE_REFERENCE', 'Duplicate prerequisite or equipment reference.', [j.id]);
  }
  const done = new Set<string>(),
    visiting = new Set<string>();
  function visit(id: string): boolean {
    if (visiting.has(id)) return true;
    if (done.has(id)) return false;
    visiting.add(id);
    for (const d of s.jobs.find((j) => j.id === id)?.dependencies ?? []) if (visit(d)) return true;
    visiting.delete(id);
    done.add(id);
    return false;
  }
  for (const j of s.jobs)
    if (visit(j.id)) {
      add('DEPENDENCY_CYCLE', 'Prerequisites contain a cycle. Remove the cycle before planning.', [
        ...visiting,
      ]);
      break;
    }
  for (const r of [...s.equipment, ...s.operators])
    for (const w of r.availability)
      if (w.start >= w.end || w.end > s.horizonMinutes)
        add('INVALID_AVAILABILITY', `Invalid availability window for ${r.name}.`);
  for (const e of s.equipment)
    for (const d of e.downtime)
      if (d.start >= d.end || d.end > s.horizonMinutes)
        add('INVALID_DOWNTIME', `Invalid downtime window for ${e.name}.`);
  for (const o of sc.outages) {
    if (!s.equipment.some((e) => e.id === o.equipmentId))
      add('UNKNOWN_OUTAGE_RESOURCE', `Unknown outage equipment: ${o.equipmentId}.`);
    if (o.start >= o.end || o.end > s.horizonMinutes)
      add('INVALID_OUTAGE', 'An outage must have positive duration inside the planning horizon.');
  }
  for (const id of sc.frozenJobIds)
    if (!s.jobs.some((j) => j.id === id)) add('UNKNOWN_FREEZE', `Unknown frozen test: ${id}.`);
  return { snapshot: s, scenario: sc, findings };
}
