import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const minute = z.number().int().min(0).max(2880);
export const intervalSchema = z.object({ start: minute, end: minute }).strict();
export const assignmentSchema = z
  .object({ jobId: id, start: minute, equipmentId: id, operatorId: id })
  .strict();
const skillSchema = z.object({ name: z.string().min(1).max(80), validUntil: minute }).strict();
export const snapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    version: z.string().min(1).max(100),
    projectKey: z.string().regex(/^[A-Z][A-Z0-9_]{1,30}$/),
    title: z.string().min(1).max(120),
    origin: z.enum(['sample', 'jira', 'import']),
    startsAt: z.string().datetime({ offset: true }),
    timezone: z.string().min(1).max(80),
    horizonMinutes: z.number().int().min(60).max(2880),
    slotMinutes: z.number().int().min(15).max(120),
    equipment: z
      .array(
        z
          .object({
            id,
            name: z.string().min(1).max(80),
            kind: z.string().min(1).max(80),
            availability: z.array(intervalSchema).min(1).max(10),
            downtime: z.array(intervalSchema).max(20),
            calibrationUntil: minute.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    operators: z
      .array(
        z
          .object({
            id,
            name: z.string().min(1).max(80),
            accountId: z.string().max(128).optional(),
            availability: z.array(intervalSchema).min(1).max(10),
            skills: z.array(skillSchema).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    jobs: z
      .array(
        z
          .object({
            id,
            issueKey: z.string().regex(/^[A-Z][A-Z0-9_]*-\d+$/),
            summary: z.string().min(1).max(250),
            duration: z.number().int().min(15).max(480),
            release: minute,
            deadline: minute,
            deadlineType: z.enum(['hard', 'target']),
            dependencies: z.array(id).max(12),
            equipmentIds: z.array(id).min(1).max(8),
            requiredSkills: z.array(z.string().min(1).max(80)).max(20),
            frozen: z.boolean(),
            baseline: assignmentSchema,
            sourceUpdatedAt: z.string().max(80).optional(),
            sourcePlanId: z.string().uuid().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();
export const scenarioSchema = z
  .object({
    outages: z.array(z.object({ equipmentId: id, start: minute, end: minute }).strict()).max(20),
    frozenJobIds: z.array(id).max(12),
    objective: z.enum(['least-disruption', 'earliest-finish']),
  })
  .strict();

export type Snapshot = z.infer<typeof snapshotSchema>;
export type Job = Snapshot['jobs'][number];
export type Equipment = Snapshot['equipment'][number];
export type Operator = Snapshot['operators'][number];
export type Assignment = z.infer<typeof assignmentSchema>;
export type Interval = z.infer<typeof intervalSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;
export interface Finding {
  code: string;
  message: string;
  jobIds: string[];
  resourceIds?: string[];
}
export type Objective = [number, number, number, number];
export interface Change {
  jobId: string;
  before: Assignment;
  after: Assignment;
  fields: string[];
  shiftMinutes: number;
}
export interface Metrics {
  changed: number;
  unchanged: number;
  lateJobs: number;
  lateMinutes: number;
  shiftMinutes: number;
  finish: number;
  waitingMinutes: number;
}
export interface SolveResult {
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'TIMEOUT' | 'INVALID_INPUT';
  snapshotVersion: string;
  objective: Scenario['objective'];
  assignments: Assignment[];
  changes: Change[];
  metrics: Metrics | null;
  findings: Finding[];
  validation: { valid: boolean; findings: Finding[] } | null;
  stats: { elapsedMs: number; nodes: number; complete: boolean; candidateCount: number; stopReason?: string };
  model: { slotMinutes: number; horizonMinutes: number; note: string };
}
export const emptyScenario = (): Scenario => ({
  outages: [],
  frozenJobIds: [],
  objective: 'least-disruption',
});
export const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
export const contains = (windows: Interval[], start: number, end: number) =>
  windows.some((w) => start >= w.start && end <= w.end);
export const sameAssignment = (a: Assignment, b: Assignment) =>
  a.start === b.start && a.equipmentId === b.equipmentId && a.operatorId === b.operatorId;
export const atMinute = (s: Snapshot, minute: number) =>
  new Date(Date.parse(s.startsAt) + minute * 60000).toISOString();
export function timeLabel(s: Snapshot, minute: number, date = false) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: s.timezone,
    hour: '2-digit',
    minute: '2-digit',
    ...(date ? ({ month: 'short', day: 'numeric' } as const) : {}),
  }).format(new Date(atMinute(s, minute)));
}
