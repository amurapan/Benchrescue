import { beforeEach, expect, it, vi } from 'vitest';
import { localService, MemoryStore } from '../src/adapters/local';
import type { PlannerService } from '../src/service/planner';
const state = vi.hoisted(() => ({ service: undefined as PlannerService | undefined }));
vi.mock('../src/adapters/forge', () => ({ forgeService: () => state.service! }));
import { handler, getSchedule, simulateOutage, prepareRecovery, explainRecovery } from '../src/index';
import type { PlanRecord } from '../src/service/contracts';
import type { SolveResult } from '../src/core/model';
import type { toolPresentation } from '../src/service/tool-presentation';
beforeEach(async () => {
  state.service = (await localService(new MemoryStore())).service;
});

it('preserves Forge authentication errors through both UI and tool entrypoints so consent can open', async () => {
  const auth = Object.assign(new Error('Authentication Required'), { name: 'NEEDS_AUTHENTICATION_ERR' });
  state.service!.gateway.identity = async () => {
    throw auth;
  };
  await expect(
    handler({ call: { functionKey: 'bootstrap', payload: {} }, context: {} } as Parameters<
      typeof handler
    >[0]),
  ).rejects.toBe(auth);
  state.service!.gateway.readIssue = async () => {
    throw auth;
  };
  await expect(getSchedule({ projectKey: 'BR' })).rejects.toBe(auth);
});
it('returns a readable domain error for a lab that has not been configured', async () => {
  const response = await handler({
    call: { functionKey: 'load', payload: { projectKey: 'NEW' } },
    context: {},
  } as Parameters<typeof handler>[0]);
  expect(response).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
  expect(await getSchedule({ projectKey: 'NEW' })).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
});
it('agent tools compute and store the same reviewable recovery without applying Jira changes', async () => {
  const payload = {
    projectKey: 'BR',
    equipmentId: 'chamber-a',
    start: '2026-12-14T09:00:00+05:00',
    end: '2026-12-14T12:00:00+05:00',
  };
  const simulated = (await simulateOutage(payload)) as { ok: boolean; data: { result: SolveResult } };
  const prepared = (await prepareRecovery(payload)) as {
    ok: boolean;
    data: { id: string; result: SolveResult };
  };
  expect(simulated.ok).toBe(true);
  expect(prepared.ok).toBe(true);
  expect(prepared.data.result.validation?.valid).toBe(true);
  expect(prepared.data.result.assignments).toEqual(simulated.data.result.assignments);
  const reviewed = await state.service!.preview(prepared.data.id);
  expect(reviewed.stale).toBe(false);
  expect(reviewed.plan.result.metrics?.changed).toBe(2);
  const explained = (await explainRecovery({ planId: prepared.data.id })) as {
    ok: boolean;
    data: Pick<PlanRecord, 'result'>;
  };
  expect(explained.data.result.assignments).toEqual(reviewed.plan.result.assignments);
  expect((await state.service!.gateway.readIssue('BR-101')).schedule).toBeNull();
  expect(await state.service!.history('BR')).toEqual([]);
});
it('supplies exact local dates and offsets to agents instead of requiring model timezone arithmetic', async () => {
  const payload = {
    projectKey: 'BR',
    equipmentId: 'electrical',
    start: '2026-12-14T10:00:00+05:00',
    end: '2026-12-14T11:00:00+05:00',
  };
  const response = (await simulateOutage(payload)) as {
    ok: boolean;
    data: { display: ReturnType<typeof toolPresentation> };
  };
  expect(response.ok).toBe(true);
  expect(response.data.display.timezone).toBe('Asia/Almaty');
  expect(response.data.display.planningOriginLocal).toBe('14 Dec 2026, 09:00 GMT+05:00');
  if (!('changes' in response.data.display)) throw new Error('Recovery display is missing changes');
  const urgent = response.data.display.changes.find((c) => c.issueKey === 'BR-103')!;
  expect(urgent.before.startLocal).toBe('14 Dec 2026, 10:00 GMT+05:00');
  expect(urgent.after.startLocal).toBe('14 Dec 2026, 11:00 GMT+05:00');
  expect(urgent.after.startUtc).toBe('2026-12-14T06:00:00.000Z');
  const saved = (await prepareRecovery(payload)) as {
    data: { id: string; display: ReturnType<typeof toolPresentation> };
  };
  const explained = (await explainRecovery({ planId: saved.data.id })) as {
    data: { display: ReturnType<typeof toolPresentation> };
  };
  expect(explained.data.display).toEqual(saved.data.display);
});
