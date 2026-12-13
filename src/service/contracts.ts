import { z } from 'zod';
import { assignmentSchema, type Scenario, type Snapshot, type SolveResult } from '../core/model';

export const schedulePropertySchema = z
  .object({
    schemaVersion: z.literal(1),
    planId: z.string().uuid(),
    projectKey: z.string().regex(/^[A-Z][A-Z0-9_]{1,30}$/),
    startsAt: z.string().datetime({ offset: true }),
    timezone: z
      .string()
      .max(80)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: zone });
          return true;
        } catch {
          return false;
        }
      }),
    assignment: assignmentSchema,
    duration: z.number().int().min(15).max(480),
    appliedAt: z.string().datetime({ offset: true }),
    appliedBy: z.string().min(1).max(128),
  })
  .strict();
export type ScheduleProperty = z.infer<typeof schedulePropertySchema>;
export interface IssueState {
  key: string;
  summary: string;
  updatedAt: string;
  schedule: ScheduleProperty | null;
}
export interface Identity {
  accountId: string;
  displayName: string;
}
export interface Project {
  key: string;
  name: string;
}
export interface Gateway {
  identity(): Promise<Identity>;
  projects(): Promise<Project[]>;
  canConfigure(projectKey: string): Promise<boolean>;
  readIssue(key: string): Promise<IssueState>;
  canEdit(key: string): Promise<boolean>;
  writeSchedule(key: string, property: ScheduleProperty): Promise<void>;
  createSampleIssue(projectKey: string, summary: string): Promise<string>;
  searchIssues(projectKey: string): Promise<{ key: string; summary: string }[]>;
}
export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  list<T>(prefix: string): Promise<T[]>;
  commit(entries: { key: string; value: unknown; ttlSeconds?: number }[]): Promise<void>;
  withLock<T>(key: string, work: () => Promise<T>): Promise<T>;
}
export interface PlanRecord {
  id: string;
  actorId: string;
  projectKey: string;
  createdAt: string;
  expiresAt: string;
  fingerprint: string;
  snapshot: Snapshot;
  issues: IssueState[];
  scenario: Scenario;
  result: SolveResult;
}
export interface ApplyOperation {
  jobId: string;
  issueKey: string;
  status: 'pending' | 'verified' | 'failed' | 'skipped';
  message: string;
  verifiedState?: IssueState;
}
export interface ApplyRecord {
  planId: string;
  actorId: string;
  projectKey: string;
  status: 'applying' | 'complete' | 'partial' | 'failed';
  startedAt: string;
  updatedAt: string;
  operations: ApplyOperation[];
}
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
export const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : 'Unexpected error. Please retry.';

// Forge must receive this original exception to launch its consent flow.
// Returning a friendly error envelope instead would prevent the user from granting access.
export function rethrowAuthentication(error: unknown): void {
  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'NEEDS_AUTHENTICATION_ERR'
  )
    throw error;
}
