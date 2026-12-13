import api, { route, type Response } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import {
  AppError,
  schedulePropertySchema,
  type Gateway,
  type Store,
  type IssueState,
  type ScheduleProperty,
  type Identity,
  type Project,
} from '../service/contracts';
import { PlannerService } from '../service/planner';

const propertyKey = 'benchrescue.schedule.v1';
async function json(response: Response, purpose: string): Promise<any> {
  if (!response.ok) {
    const code =
      response.status === 401 || response.status === 403
        ? 'ACCESS_DENIED'
        : response.status === 429
          ? 'RATE_LIMITED'
          : 'JIRA_ERROR';
    throw new AppError(
      code,
      `${purpose} failed (Jira ${response.status}). Check permissions, app consent, and retry when the service is available.`,
    );
  }
  return response.status === 204 ? undefined : response.json();
}

export class ForgeGateway implements Gateway {
  private user?: Identity;
  private issueTypes = new Map<string, string>();
  async identity(): Promise<Identity> {
    if (this.user) return this.user;
    const user = await json(await api.asUser().requestJira(route`/rest/api/3/myself`), 'User authentication');
    if (!user.accountId)
      throw new AppError(
        'AUTH_REQUIRED',
        'Open BenchRescue in Jira and grant app consent before using remote tools.',
      );
    this.user = { accountId: user.accountId, displayName: user.displayName };
    return this.user;
  }
  async projects(): Promise<Project[]> {
    const r = await json(
      await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`),
      'Project lookup',
    );
    return r.values.map((p: { key: string; name: string }) => ({ key: p.key, name: p.name }));
  }
  async canConfigure(projectKey: string) {
    const r = await json(
      await api
        .asUser()
        .requestJira(
          route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS`,
        ),
      'Configuration permission check',
    );
    return r.permissions?.ADMINISTER_PROJECTS?.havePermission === true;
  }
  async readIssue(key: string): Promise<IssueState> {
    const issue = await json(
      await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${key}?fields=summary,updated&properties=${propertyKey}`),
      'Test lookup',
    );
    return {
      key: issue.key,
      summary: issue.fields.summary,
      updatedAt: issue.fields.updated,
      schedule:
        issue.properties?.[propertyKey] == null
          ? null
          : schedulePropertySchema.parse(issue.properties[propertyKey]),
    };
  }
  async canEdit(key: string) {
    const r = await json(
      await api
        .asUser()
        .requestJira(route`/rest/api/3/mypermissions?issueKey=${key}&permissions=EDIT_ISSUES`),
      'Edit permission check',
    );
    return r.permissions?.EDIT_ISSUES?.havePermission === true;
  }
  async writeSchedule(key: string, property: ScheduleProperty) {
    const response = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${key}/properties/${propertyKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(property),
      });
    // Jira returns an empty 201 for a new property and 204 for an update.
    // The service independently reads the property back; no write response body is needed.
    if (!response.ok) await json(response, 'Schedule write');
  }
  async createSampleIssue(projectKey: string, summary: string) {
    let issueTypeId = this.issueTypes.get(projectKey);
    if (!issueTypeId) {
      const meta = await json(
        await api
          .asUser()
          .requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`),
        'Issue type lookup',
      );
      const types = meta.issueTypes ?? meta.values ?? [];
      const task =
        types.find(
          (t: any) =>
            !t.subtask &&
            (t.untranslatedName ?? t.name)?.toLowerCase() === 'task' &&
            (t.hierarchyLevel == null || t.hierarchyLevel === 0),
        ) ?? types.find((t: any) => !t.subtask && t.hierarchyLevel === 0);
      if (!task)
        throw new AppError(
          'NO_ISSUE_TYPE',
          'No creatable standard issue type is available. Import existing Jira tests instead.',
        );
      issueTypeId = String(task.id);
      this.issueTypes.set(projectKey, issueTypeId);
    }
    const fields = {
      project: { key: projectKey },
      issuetype: { id: issueTypeId },
      summary,
      labels: ['benchrescue-sample'],
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Synthetic BenchRescue demonstration test. Equipment, operators and deadlines are sample planning data; no physical work is authorized.',
              },
            ],
          },
        ],
      },
    };
    const created = await json(
      await api.asUser().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }),
      'Sample issue creation',
    );
    return created.key as string;
  }
  async searchIssues(projectKey: string): Promise<{ key: string; summary: string }[]> {
    if (!/^[A-Z][A-Z0-9_]{1,30}$/.test(projectKey))
      throw new AppError('INVALID_PROJECT', 'Invalid project key.');
    const jql = `project = "${projectKey}" ORDER BY updated DESC`;
    const r = await json(
      await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=50&fields=summary`),
      'Test search',
    );
    return r.issues.map((i: any) => ({ key: i.key, summary: i.fields.summary }));
  }
}
export class ForgeStore implements Store {
  get<T>(key: string) {
    return kvs.get<T>(key);
  }
  set<T>(key: string, value: T, ttlSeconds?: number) {
    return kvs.set(key, value, ttlSeconds ? { ttl: { value: ttlSeconds, unit: 'SECONDS' } } : undefined);
  }
  async list<T>(prefix: string): Promise<T[]> {
    const values: T[] = [];
    let cursor: string | undefined;
    // Bounded history scan. Records are already scoped to caller + project.
    for (let page = 0; page < 4; page++) {
      let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
      if (cursor) q = q.cursor(cursor);
      const r = await q.getMany();
      values.push(...r.results.map((v) => v.value as T));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return values;
  }
  async commit(entries: { key: string; value: unknown; ttlSeconds?: number }[]) {
    const tx = kvs.transact();
    for (const e of entries)
      tx.set(
        e.key,
        e.value,
        undefined,
        e.ttlSeconds ? { ttl: { value: e.ttlSeconds, unit: 'SECONDS' } } : undefined,
      );
    await tx.execute();
  }
  async withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    const lockKey = 'lock:' + key,
      owner = crypto.randomUUID();
    try {
      await kvs.set(lockKey, { owner }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 5, unit: 'MINUTES' } });
    } catch {
      throw new AppError(
        'BUSY',
        'The lab is busy or its write lock is unavailable. Retry shortly; an interrupted operation may hold the lock for five minutes.',
      );
    }
    // Lease exceeds the Forge invocation lifetime. Never steal or overwrite a live lease.
    try {
      return await work();
    } finally {
      const lock = await kvs.get<{ owner: string }>(lockKey);
      if (lock?.owner === owner) await kvs.delete(lockKey);
    }
  }
}
export const forgeService = () => new PlannerService(new ForgeGateway(), new ForgeStore(), 'forge');
