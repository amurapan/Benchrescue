import { z } from 'zod';
import { checkInput } from '../core/input';
import { type Snapshot, type Scenario, emptyScenario, assignmentSchema, sameAssignment } from '../core/model';
import { solve, outageImpact } from '../core/solver';
import { validatePlan } from '../core/validate';
import { sampleSnapshot } from '../fixtures/sample';
import {
  AppError,
  errorMessage,
  rethrowAuthentication,
  type Gateway,
  type Store,
  type PlanRecord,
  type ApplyRecord,
  type IssueState,
  type ScheduleProperty,
} from './contracts';

const projectSchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,30}$/);
const planIdSchema = z.string().uuid();
function stable(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return (
    '{' +
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ':' + stable(v))
      .join(',') +
    '}'
  );
}
export async function fingerprint(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(value)));
  return [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export class PlannerService {
  constructor(
    readonly gateway: Gateway,
    readonly store: Store,
    readonly mode: 'local' | 'forge',
  ) {}
  async bootstrap() {
    return {
      identity: await this.gateway.identity(),
      projects: await this.gateway.projects(),
      mode: this.mode,
    };
  }
  async load(
    projectKey: string,
  ): Promise<{ snapshot: Snapshot; issues: IssueState[]; canConfigure: boolean }> {
    projectSchema.parse(projectKey);
    const stored = await this.store.get<Snapshot>('workspace:' + projectKey);
    if (!stored) throw new AppError('NOT_CONFIGURED', 'Set up this lab to start planning.');
    const checked = checkInput(stored, emptyScenario());
    if (checked.findings.length)
      throw new AppError(
        'INVALID_STORED_DATA',
        'Stored configuration needs repair. Import a valid lab configuration.',
      );
    // No stored summary, schedule or history is returned until ALL underlying issues pass fresh asUser reads.
    let issues: IssueState[];
    try {
      issues = await Promise.all(stored.jobs.map((j) => this.gateway.readIssue(j.issueKey)));
    } catch (e) {
      rethrowAuthentication(e);
      throw new AppError(
        'ACCESS_DENIED',
        'This lab is unavailable or you cannot read every linked test. Ask the project administrator to check access.',
      );
    }
    const snapshot = structuredClone(stored);
    for (const j of snapshot.jobs) {
      const current = issues.find((i) => i.key === j.issueKey)!;
      j.summary = current.summary;
      j.sourceUpdatedAt = current.updatedAt;
      delete j.sourcePlanId;
      if (current.schedule) {
        const p = current.schedule;
        if (
          p.schemaVersion !== 1 ||
          p.projectKey !== projectKey ||
          p.startsAt !== snapshot.startsAt ||
          p.duration !== j.duration ||
          !assignmentSchema.safeParse(p.assignment).success ||
          p.assignment.jobId !== j.id
        )
          throw new AppError(
            'SCHEDULE_MISMATCH',
            'A linked issue has a schedule from a different configuration. Review the lab data before planning.',
          );
        j.baseline = p.assignment;
        j.sourcePlanId = p.planId;
      }
    }
    const finalCheck = checkInput(snapshot, emptyScenario());
    if (finalCheck.findings.length)
      throw new AppError(
        'INVALID_SOURCE_DATA',
        'A source schedule no longer matches the configured resources or horizon. Repair the lab configuration.',
      );
    // Source fingerprint includes property bodies because Jira property edits may not update fields.updated.
    snapshot.version = await fingerprint({ configurationVersion: stored.version, issues });
    return { snapshot, issues, canConfigure: await this.gateway.canConfigure(projectKey) };
  }
  async configure(raw: unknown, expectedVersion?: string): Promise<void> {
    const check = checkInput(raw, emptyScenario());
    if (check.findings.length || !check.snapshot)
      throw new AppError('INVALID_INPUT', check.findings.map((f) => f.message).join(' '));
    const s = check.snapshot;
    if (!s.jobs.every((j) => j.issueKey.startsWith(s.projectKey + '-')))
      throw new AppError('PROJECT_MISMATCH', 'All tests must belong to the selected Jira project.');
    if (!(await this.gateway.canConfigure(s.projectKey)))
      throw new AppError(
        'ACCESS_DENIED',
        'Project administration permission is required to configure lab constraints.',
      );
    await this.store.withLock('project:' + s.projectKey, async () => {
      const previous = await this.store.get<Snapshot>('workspace:' + s.projectKey);
      if (previous) {
        const loaded = await this.load(s.projectKey);
        if (!expectedVersion || expectedVersion !== loaded.snapshot.version)
          throw new AppError('STALE_CONFIGURATION', 'Lab data changed. Reload it before saving.');
        if (s.startsAt !== previous.startsAt && loaded.issues.some((i) => i.schedule))
          throw new AppError(
            'HORIZON_LOCKED',
            'This planning origin already has applied schedules. Use a new project for a new planning period in this version.',
          );
      }
      const sources = await Promise.all(s.jobs.map((j) => this.gateway.readIssue(j.issueKey)));
      for (const j of s.jobs) {
        const applied = sources.find((i) => i.key === j.issueKey)?.schedule;
        if (
          applied &&
          (applied.assignment.jobId !== j.id ||
            !sameAssignment(applied.assignment, j.baseline) ||
            applied.duration !== j.duration)
        )
          throw new AppError(
            'APPLIED_ASSIGNMENT',
            'Use recovery planning to move an applied test. Changing its identity or duration requires a new planning period in this version.',
          );
      }
      s.version = crypto.randomUUID();
      if (this.mode === 'forge') s.origin = s.origin === 'sample' ? 'sample' : 'jira';
      await this.store.set('workspace:' + s.projectKey, s);
    });
  }
  async seed(projectKey: string) {
    projectSchema.parse(projectKey);
    if (!(await this.gateway.canConfigure(projectKey)))
      throw new AppError(
        'ACCESS_DENIED',
        'Project administration permission is required to create the sample lab.',
      );
    return this.store.withLock('project:' + projectKey, async () => {
      if (await this.store.get<Snapshot>('workspace:' + projectKey))
        throw new AppError(
          'ALREADY_CONFIGURED',
          'This project already has a lab. No sample issues were created.',
        );
      const s = sampleSnapshot();
      s.projectKey = projectKey;
      // A persisted creation ledger resumes successful creations after an interrupted setup.
      const ledger = (await this.store.get<Record<string, string>>('seed:' + projectKey)) ?? {};
      for (const j of s.jobs) {
        if (ledger[j.id] === '__CREATION_PENDING__')
          throw new AppError(
            'SEED_UNCERTAIN',
            'A prior sample creation was interrupted before its outcome was recorded. Check the Jira issues labeled benchrescue-sample and import their keys; no duplicate creation was attempted.',
          );
        if (!ledger[j.id]) {
          ledger[j.id] = '__CREATION_PENDING__';
          await this.store.set('seed:' + projectKey, ledger);
          ledger[j.id] = await this.gateway.createSampleIssue(
            projectKey,
            '[BenchRescue sample] ' + j.summary,
          );
          await this.store.set('seed:' + projectKey, ledger);
        }
        j.issueKey = ledger[j.id];
      }
      s.version = crypto.randomUUID();
      await this.store.set('workspace:' + projectKey, s);
      return { created: Object.values(ledger), snapshot: s };
    });
  }
  async calculate(projectKey: string, scenario: Scenario, expectedVersion?: string): Promise<PlanRecord> {
    const actor = await this.gateway.identity(),
      loaded = await this.load(projectKey);
    if (expectedVersion && loaded.snapshot.version !== expectedVersion)
      throw new AppError(
        'STALE_INPUT',
        'The lab changed while this scenario was being edited. Reload the lab and select the outage again.',
      );
    const result = solve(loaded.snapshot, scenario);
    const id = crypto.randomUUID(),
      createdAt = new Date().toISOString();
    const plan: PlanRecord = {
      id,
      actorId: actor.accountId,
      projectKey,
      createdAt,
      expiresAt: new Date(Date.now() + 30 * 60000).toISOString(),
      fingerprint: loaded.snapshot.version,
      snapshot: loaded.snapshot,
      issues: loaded.issues,
      scenario,
      result,
    };
    await this.store.set('plan:' + id, plan, 24 * 3600);
    return plan;
  }
  async getPlan(id: string): Promise<PlanRecord> {
    planIdSchema.parse(id);
    const actor = await this.gateway.identity(),
      plan = await this.store.get<PlanRecord>('plan:' + id);
    if (!plan || plan.actorId !== actor.accountId)
      throw new AppError(
        'PLAN_UNAVAILABLE',
        'This plan is unavailable to the current user. Recalculate it in your session.',
      );
    try {
      await Promise.all(plan.issues.map((issue) => this.gateway.readIssue(issue.key)));
    } catch (e) {
      rethrowAuthentication(e);
      throw new AppError(
        'ACCESS_DENIED',
        'This proposal is unavailable or you no longer have access to all of its original tests.',
      );
    }
    return plan;
  }
  async impact(projectKey: string, scenario: Scenario) {
    const { snapshot } = await this.load(projectKey);
    const check = checkInput(snapshot, scenario);
    if (check.findings.length)
      throw new AppError('INVALID_INPUT', check.findings.map((f) => f.message).join(' '));
    return { snapshotVersion: snapshot.version, ...outageImpact(snapshot, scenario) };
  }
  async history(projectKey: string): Promise<ApplyRecord[]> {
    const actor = await this.gateway.identity();
    await this.load(projectKey);
    const records = await this.store.list<ApplyRecord>(`history:${actor.accountId}:${projectKey}:`);
    const recent = records.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 25);
    const originalKeys = [...new Set(recent.flatMap((r) => r.operations.map((op) => op.issueKey)))];
    try {
      await Promise.all(originalKeys.map((key) => this.gateway.readIssue(key)));
    } catch (e) {
      rethrowAuthentication(e);
      throw new AppError(
        'ACCESS_DENIED',
        'Some historical tests are no longer accessible. Their cached application records have not been returned.',
      );
    }
    return recent;
  }
  async preview(id: string) {
    const plan = await this.getPlan(id),
      current = await this.load(plan.projectKey);
    const existing = await this.store.get<ApplyRecord>('apply:' + id);
    return {
      plan,
      stale: current.snapshot.version !== plan.fingerprint && !existing,
      expired: Date.now() > Date.parse(plan.expiresAt),
      existing,
      writes: plan.result.changes.map((d) => ({
        issueKey: plan.snapshot.jobs.find((j) => j.id === d.jobId)!.issueKey,
        propertyKey: 'benchrescue.schedule.v1',
        assignment: d.after,
      })),
    };
  }
  async apply(id: string, confirmedFingerprint: string): Promise<ApplyRecord> {
    const plan = await this.getPlan(id);
    if (confirmedFingerprint !== plan.fingerprint)
      throw new AppError('CONFIRMATION_MISMATCH', 'Confirmation does not match this plan. Review it again.');
    if (
      !['OPTIMAL', 'FEASIBLE'].includes(plan.result.status) ||
      !validatePlan(plan.snapshot, plan.scenario, plan.result.assignments).valid
    )
      throw new AppError('INVALID_PLAN', 'Only a fully validated feasible plan can be applied.');
    return this.store.withLock('project:' + plan.projectKey, async () => {
      let record = await this.store.get<ApplyRecord>('apply:' + id);
      const current = await this.load(plan.projectKey);
      if (record?.status === 'complete') return record; // Idempotent: no writes on a repeated request.
      if (Date.now() > Date.parse(plan.expiresAt))
        throw new AppError('PLAN_EXPIRED', 'This plan has expired. Recalculate against current Jira data.');
      const stored = await this.store.get<Snapshot>('workspace:' + plan.projectKey);
      // Reconstruct the source fingerprint allowing only writes from this exact prior attempt.
      const reconstructed = await Promise.all(
        current.issues.map(async (issue) => {
          const old = plan.issues.find((i) => i.key === issue.key)!;
          const op = record?.operations.find((o) => o.issueKey === issue.key);
          if (op?.verifiedState && stable(op.verifiedState) === stable(issue)) return old;
          // A crash may occur after Jira accepted the PUT but before progress persisted.
          const change = plan.result.changes.find(
            (d) => plan.snapshot.jobs.find((j) => j.id === d.jobId)?.issueKey === issue.key,
          );
          if (
            change &&
            issue.schedule?.planId === id &&
            sameAssignment(issue.schedule.assignment, change.after) &&
            issue.updatedAt === old.updatedAt &&
            issue.summary === old.summary
          )
            return old;
          return issue;
        }),
      );
      if (
        (await fingerprint({ configurationVersion: stored!.version, issues: reconstructed })) !==
        plan.fingerprint
      )
        throw new AppError(
          'STALE_PLAN',
          'Jira data or lab constraints changed after calculation. Reload and calculate again.',
        );
      // Normalize and validate the accepted calendar before attempting any source mutation.
      for (const equipment of stored!.equipment) {
        const windows = [
          ...equipment.downtime,
          ...plan.scenario.outages
            .filter((o) => o.equipmentId === equipment.id)
            .map(({ start, end }) => ({ start, end })),
        ].sort((a, b) => a.start - b.start);
        equipment.downtime = [];
        for (const w of windows) {
          const last = equipment.downtime.at(-1);
          if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
          else equipment.downtime.push({ ...w });
        }
      }
      if (checkInput(stored, emptyScenario()).findings.length)
        throw new AppError(
          'CALENDAR_LIMIT',
          'The accepted calendar exceeds this version’s data limits. Simplify its downtime windows before applying.',
        );
      if (!record)
        record = {
          planId: id,
          actorId: plan.actorId,
          projectKey: plan.projectKey,
          status: 'applying',
          startedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          operations: plan.result.changes.map((c) => ({
            jobId: c.jobId,
            issueKey: plan.snapshot.jobs.find((j) => j.id === c.jobId)!.issueKey,
            status: 'pending',
            message: 'Waiting for write and read-back.',
          })),
        };
      const save = async () => {
        record!.updatedAt = new Date().toISOString();
        await this.store.set('apply:' + id, record);
        await this.store.set(`history:${plan.actorId}:${plan.projectKey}:${id}`, record, 90 * 86400);
      };
      // Check every target before the first write; partial write failures are still possible after this point.
      for (const op of record.operations)
        if (!(await this.gateway.canEdit(op.issueKey)))
          throw new AppError(
            'EDIT_DENIED',
            'You need edit permission on every test being changed. No new writes were attempted.',
          );
      record.status = 'applying';
      await save();
      const started = Date.now();
      for (const op of record.operations) {
        const j = plan.snapshot.jobs.find((j) => j.id === op.jobId)!,
          assignment = plan.result.assignments.find((a) => a.jobId === op.jobId)!;
        try {
          if (Date.now() - started > 15000)
            throw new AppError(
              'APPLY_BUDGET',
              'Write time budget reached. Retry to continue verified progress.',
            );
          const before = await this.gateway.readIssue(op.issueKey);
          if (before.schedule?.planId === id && sameAssignment(before.schedule.assignment, assignment)) {
            op.status = 'verified';
            op.verifiedState = before;
            op.message = 'Already applied; read-back verified.';
            await save();
            continue;
          }
          if (stable(before) !== stable(plan.issues.find((i) => i.key === op.issueKey)))
            throw new AppError(
              'SOURCE_CHANGED',
              'This issue changed during application. Recalculate before continuing.',
            );
          const property: ScheduleProperty = {
            schemaVersion: 1,
            planId: id,
            projectKey: plan.projectKey,
            startsAt: plan.snapshot.startsAt,
            timezone: plan.snapshot.timezone,
            assignment,
            duration: j.duration,
            appliedAt: record.startedAt,
            appliedBy: plan.actorId,
          };
          await this.gateway.writeSchedule(op.issueKey, property);
          const after = await this.gateway.readIssue(op.issueKey);
          if (stable(after.schedule) !== stable(property))
            throw new AppError(
              'READBACK_MISMATCH',
              'Jira did not return the exact schedule written. No success was assumed.',
            );
          op.status = 'verified';
          op.verifiedState = after;
          op.message = 'Schedule written and read back from the source.';
        } catch (e) {
          rethrowAuthentication(e);
          op.status = 'failed';
          op.message = errorMessage(e);
        }
        await save();
        if (op.status === 'failed') break; // Stop on first failure to limit partial mutation.
      }
      const count = record.operations.filter((o) => o.status === 'verified').length;
      record.status = count === record.operations.length ? 'complete' : count ? 'partial' : 'failed';
      if (record.status === 'complete') {
        // Commit accepted outages along with success. Future plans must not reuse the failed bench.
        stored!.version = crypto.randomUUID();
        record.updatedAt = new Date().toISOString();
        await this.store.commit([
          { key: 'workspace:' + plan.projectKey, value: stored },
          { key: 'apply:' + id, value: record },
          { key: `history:${plan.actorId}:${plan.projectKey}:${id}`, value: record, ttlSeconds: 90 * 86400 },
        ]);
      } else await save();
      return record;
    });
  }
}
