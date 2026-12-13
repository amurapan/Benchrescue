import {
  timeLabel,
  atMinute,
  type Snapshot,
  type Scenario,
  type Job,
  type Assignment,
  type SolveResult,
} from '../core/model';
import { equipmentName, personName } from '../core/explain';
export const statusLabel: Record<SolveResult['status'], string> = {
  OPTIMAL: 'Optimal on this grid',
  FEASIBLE: 'Valid · search limit reached',
  INFEASIBLE: 'No valid plan on this grid',
  TIMEOUT: 'Search limit reached without a plan',
  INVALID_INPUT: 'Input needs attention',
};
export const preference = (mode: Scenario['objective']) =>
  mode === 'least-disruption' ? 'Least disruption' : 'Earlier completion';
export const titleFor = (j: Job) => j.summary.replace(/^\[BenchRescue sample\]\s*/i, '');
export const dayLabel = (s: Snapshot, minute: number, full = false) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: s.timezone,
    day: 'numeric',
    month: 'short',
    ...(full ? { weekday: 'short' as const, year: 'numeric' as const } : {}),
  }).format(new Date(atMinute(s, minute)));
export const range = (s: Snapshot, start: number, end: number) =>
  timeLabel(s, start, true) + ' – ' + timeLabel(s, end, dayLabel(s, start) !== dayLabel(s, end));
export const booking = (s: Snapshot, a: Assignment) => [
  equipmentName(s, a.equipmentId),
  timeLabel(s, a.start, true),
  personName(s, a.operatorId),
];
export function plural(n: number, singular: string, plural = singular + 's') {
  return n + ' ' + (n === 1 ? singular : plural);
}
export function outageSummary(s: Snapshot, sc: Scenario) {
  return (
    sc.outages.map((o) => equipmentName(s, o.equipmentId) + ' · ' + range(s, o.start, o.end)).join('  /  ') ||
    'No new downtime'
  );
}
export const isSolution = (r: SolveResult) =>
  !!r.validation?.valid && !!r.metrics && ['OPTIMAL', 'FEASIBLE'].includes(r.status);
