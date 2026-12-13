import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ request: vi.fn(), app: vi.fn(), data: new Map<string, any>() }));
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira: mock.request }), asApp: mock.app },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce(
      (out, s, i) => out + s + (i < values.length ? encodeURIComponent(String(values[i])) : ''),
      '',
    ),
}));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => mock.data.get(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && mock.data.has(key)) throw new Error('exists');
      mock.data.set(key, value);
    },
    delete: async (key: string) => {
      mock.data.delete(key);
    },
  },
  WhereConditions: { beginsWith: (v: string) => v },
}));
import { ForgeGateway, ForgeStore } from '../src/adapters/forge';
import type { ScheduleProperty } from '../src/service/contracts';
beforeEach(() => {
  mock.request.mockReset();
  mock.app.mockReset();
  mock.data.clear();
});
it('reads schedules through current-user APIs and never substitutes app-wide access', async () => {
  mock.request.mockResolvedValue(
    new Response(
      JSON.stringify({ key: 'BR-101', fields: { summary: 'Test', updated: '2026-12-08' }, properties: {} }),
    ),
  );
  const gateway = new ForgeGateway();
  expect((await gateway.readIssue('BR-101')).schedule).toBeNull();
  expect(mock.request.mock.calls[0][0]).toContain(
    '/rest/api/3/issue/BR-101?fields=summary,updated&properties=benchrescue.schedule.v1',
  );
  mock.request.mockResolvedValue(new Response('{}', { status: 403 }));
  await expect(gateway.readIssue('BR-101')).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  expect(mock.app).not.toHaveBeenCalled();
});
it('rejects malformed external properties before they can break the UI or become trusted assignments', async () => {
  mock.request.mockResolvedValue(
    new Response(
      JSON.stringify({
        key: 'BR-101',
        fields: { summary: 'Test', updated: 'today' },
        properties: { 'benchrescue.schedule.v1': { timezone: 'invalid', assignment: 'not-an-assignment' } },
      }),
    ),
  );
  await expect(new ForgeGateway().readIssue('BR-101')).rejects.toThrow();
});
it('checks edit permission against the issue, not a project-level approximation', async () => {
  mock.request.mockResolvedValue(
    new Response(JSON.stringify({ permissions: { EDIT_ISSUES: { havePermission: false } } })),
  );
  expect(await new ForgeGateway().canEdit('BR-101')).toBe(false);
  expect(mock.request.mock.calls[0][0]).toContain('issueKey=BR-101&permissions=EDIT_ISSUES');
});
it.each([201, 204])(
  'accepts an empty %i property-write response and writes only the app-owned property',
  async (status) => {
    const p: ScheduleProperty = {
      schemaVersion: 1,
      planId: crypto.randomUUID(),
      projectKey: 'BR',
      startsAt: '2026-12-14T04:00:00Z',
      timezone: 'Asia/Almaty',
      assignment: { jobId: 'a', start: 0, equipmentId: 'e', operatorId: 'o' },
      duration: 60,
      appliedAt: new Date().toISOString(),
      appliedBy: 'user',
    };
    mock.request.mockResolvedValue(new Response(null, { status }));
    await new ForgeGateway().writeSchedule('BR-101', p);
    const [path, request] = mock.request.mock.calls[0];
    expect(path).toBe('/rest/api/3/issue/BR-101/properties/benchrescue.schedule.v1');
    expect(request.method).toBe('PUT');
    expect(JSON.parse(request.body)).toEqual(p);
    expect(mock.app).not.toHaveBeenCalled();
    mock.request.mockResolvedValue(new Response(null, { status: 403 }));
    await expect(new ForgeGateway().writeSchedule('BR-101', p)).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
  },
);
it('selects a translated Task instead of an Epic and caches metadata for the batch', async () => {
  let count = 0;
  mock.request.mockImplementation(
    async (path: string) =>
      new Response(
        JSON.stringify(
          path.includes('createmeta')
            ? {
                issueTypes: [
                  { id: 'epic', name: 'Эпик', untranslatedName: 'Epic', subtask: false, hierarchyLevel: 1 },
                  { id: 'task', name: 'Задача', untranslatedName: 'Task', subtask: false, hierarchyLevel: 0 },
                ],
              }
            : { key: 'BR-' + ++count },
        ),
      ),
  );
  const gateway = new ForgeGateway();
  await gateway.createSampleIssue('BR', 'sample 1');
  await gateway.createSampleIssue('BR', 'sample 2');
  expect(mock.request.mock.calls.filter((c) => c[0].includes('createmeta'))).toHaveLength(1);
  expect(
    mock.request.mock.calls
      .filter((c) => c[1]?.method === 'POST')
      .map((c) => JSON.parse(c[1].body).fields.issuetype.id),
  ).toEqual(['task', 'task']);
});
it('does not create an Epic when no standard issue type is available', async () => {
  mock.request.mockResolvedValue(
    new Response(
      JSON.stringify({
        issueTypes: [
          { id: 'epic', name: 'Epic', subtask: false, hierarchyLevel: 1 },
          { id: 'child', name: 'Sub-task', subtask: true, hierarchyLevel: -1 },
        ],
      }),
    ),
  );
  await expect(new ForgeGateway().createSampleIssue('BR', 'sample')).rejects.toMatchObject({
    code: 'NO_ISSUE_TYPE',
  });
  expect(mock.request).toHaveBeenCalledTimes(1);
});
it('fails closed on an existing KVS lease and releases its own lease after work', async () => {
  const store = new ForgeStore();
  await store.withLock('project:BR', async () => {
    await expect(store.withLock('project:BR', async () => 'unsafe')).rejects.toMatchObject({ code: 'BUSY' });
  });
  expect(mock.data.has('lock:project:BR')).toBe(false);
  await expect(
    store.withLock('project:BR', async () => {
      throw new Error('work failed');
    }),
  ).rejects.toThrow('work failed');
  expect(mock.data.has('lock:project:BR')).toBe(false);
});
