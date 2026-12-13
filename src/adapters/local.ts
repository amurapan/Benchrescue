import {
  type Gateway,
  type Store,
  type IssueState,
  type ScheduleProperty,
  AppError,
} from '../service/contracts';
import { sampleSnapshot } from '../fixtures/sample';
import { PlannerService } from '../service/planner';

export class MemoryStore implements Store {
  readonly data = new Map<string, unknown>();
  readonly locks = new Set<string>();
  async get<T>(key: string): Promise<T | undefined> {
    return structuredClone(this.data.get(key)) as T | undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.data.set(key, structuredClone(value));
  }
  async list<T>(prefix: string): Promise<T[]> {
    return [...this.data].filter(([k]) => k.startsWith(prefix)).map(([, v]) => structuredClone(v) as T);
  }
  async commit(entries: { key: string; value: unknown }[]) {
    for (const e of entries) this.data.set(e.key, structuredClone(e.value));
  }
  async withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (this.locks.has(key))
      throw new AppError('BUSY', 'Another operation is updating this lab. Retry shortly.');
    this.locks.add(key);
    try {
      return await work();
    } finally {
      this.locks.delete(key);
    }
  }
}
export class BrowserStore implements Store {
  private key = 'benchrescue.local.v1';
  private read(): Record<string, unknown> {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? '{}');
    } catch {
      throw new AppError(
        'LOCAL_STORAGE',
        'Local sample data could not be read. Reset the sandbox to start again.',
      );
    }
  }
  async get<T>(key: string): Promise<T | undefined> {
    return this.read()[key] as T | undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    const all = this.read();
    all[key] = value;
    localStorage.setItem(this.key, JSON.stringify(all));
  }
  async list<T>(prefix: string): Promise<T[]> {
    return Object.entries(this.read())
      .filter(([k]) => k.startsWith(prefix))
      .map(([, v]) => v as T);
  }
  async commit(entries: { key: string; value: unknown }[]) {
    const all = this.read();
    for (const e of entries) all[e.key] = e.value;
    localStorage.setItem(this.key, JSON.stringify(all));
  }
  async withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (!navigator.locks)
      throw new AppError('LOCK_UNAVAILABLE', 'Use a browser with Web Locks support for safe sandbox writes.');
    return navigator.locks.request('benchrescue:' + key, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new AppError('BUSY', 'This lab is being updated in another tab. Retry shortly.');
      return work();
    });
  }
  reset() {
    localStorage.removeItem(this.key);
  }
}
export class LocalGateway implements Gateway {
  actorId = 'local-coordinator';
  deniedReads = new Set<string>();
  deniedEdits = new Set<string>();
  failWriteKey: string | null = null;
  writes: string[] = [];
  constructor(readonly store: Store) {}
  async identity() {
    return { accountId: this.actorId, displayName: 'Lab coordinator' };
  }
  async projects() {
    return [{ key: 'BR', name: 'Battery systems lab' }];
  }
  async canConfigure() {
    return this.actorId === 'local-coordinator';
  }
  async readIssue(key: string): Promise<IssueState> {
    if (this.deniedReads.has(key)) throw new AppError('FORBIDDEN', 'Issue is unavailable.');
    const issue = await this.store.get<IssueState>('issue:' + key);
    if (!issue) throw new AppError('NOT_FOUND', 'Issue is unavailable.');
    return issue;
  }
  async canEdit(key: string) {
    return !this.deniedEdits.has(key) && !this.deniedReads.has(key);
  }
  async writeSchedule(key: string, schedule: ScheduleProperty) {
    if (this.failWriteKey === key)
      throw new AppError('SOURCE_UNAVAILABLE', 'The source rejected this write. Retry after it recovers.');
    if (!(await this.canEdit(key))) throw new AppError('FORBIDDEN', 'Edit permission is required.');
    const issue = await this.readIssue(key);
    issue.schedule = schedule;
    this.writes.push(key);
    await this.store.set('issue:' + key, issue);
  }
  async createSampleIssue(projectKey: string, summary: string) {
    const index = ((await this.store.get<number>('issue-counter')) ?? 100) + 1,
      key = `${projectKey}-${index}`;
    await this.store.commit([
      { key: 'issue:' + key, value: { key, summary, updatedAt: new Date().toISOString(), schedule: null } },
      { key: 'issue-counter', value: index },
    ]);
    return key;
  }
  async searchIssues(projectKey: string) {
    return (await this.store.list<IssueState>('issue:' + projectKey + '-'))
      .filter((i) => !this.deniedReads.has(i.key))
      .map(({ key, summary }) => ({ key, summary }));
  }
}
export async function localService(store: Store = new BrowserStore()) {
  const gateway = new LocalGateway(store),
    service = new PlannerService(gateway, store, 'local');
  if (!(await store.get('initialized')))
    await store.withLock('init', async () => {
      if (await store.get('initialized')) return;
      const s = sampleSnapshot();
      await store.commit([
        ...s.jobs.map((j) => ({
          key: 'issue:' + j.issueKey,
          value: {
            key: j.issueKey,
            summary: j.summary,
            updatedAt: '2026-12-08T12:00:00.000Z',
            schedule: null,
          },
        })),
        { key: 'workspace:BR', value: s },
        { key: 'issue-counter', value: 108 },
        { key: 'initialized', value: true },
      ]);
    });
  return { gateway, service, store };
}
