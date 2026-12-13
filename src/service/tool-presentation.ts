import type { Assignment, Snapshot, SolveResult, Scenario } from '../core/model';

import { exposure, explainMove } from '../core/explain';

// Supply source-derived display values so an agent need not do timezone arithmetic.
export function toolPresentation(snapshot: Snapshot, result?: SolveResult, scenario?: Scenario) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: snapshot.timezone,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  });
  const instant = (minutes: number) => new Date(Date.parse(snapshot.startsAt) + minutes * 60000);
  const describe = (a: Assignment) => {
    const job = snapshot.jobs.find((j) => j.id === a.jobId)!;
    return {
      startLocal: format.format(instant(a.start)),
      endLocal: format.format(instant(a.start + job.duration)),
      startUtc: instant(a.start).toISOString(),
      equipment: snapshot.equipment.find((e) => e.id === a.equipmentId)!.name,
      operator: snapshot.operators.find((o) => o.id === a.operatorId)!.name,
    };
  };
  return {
    timezone: snapshot.timezone,
    planningOriginLocal: format.format(instant(0)),
    timestampPolicy:
      'Use these preformatted local timestamps verbatim. The explicit GMT offset is authoritative; do not recalculate it from memory.',
    ...(scenario ? { impact: exposure(snapshot, scenario, result) } : {}),
    ...(result
      ? {
          changes: result.changes.map((c) => ({
            issueKey: snapshot.jobs.find((j) => j.id === c.jobId)!.issueKey,
            ...(scenario ? { ifReverted: explainMove(snapshot, scenario, result, c.jobId)?.text } : {}),
            before: describe(c.before),
            after: describe(c.after),
          })),
        }
      : {
          currentAssignments: snapshot.jobs.map((j) => ({ issueKey: j.issueKey, ...describe(j.baseline) })),
        }),
  };
}
