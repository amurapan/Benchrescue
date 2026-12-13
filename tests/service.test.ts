import { expect, it } from 'vitest';
import { localService, MemoryStore, LocalGateway } from '../src/adapters/local';
import { PlannerService } from '../src/service/planner';
import { sampleOutage } from '../src/fixtures/sample';
import { emptyScenario } from '../src/core/model';

it('applies real adapter writes, verifies them, and never duplicates on retry', async () => {
  const { service, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  const applied = await service.apply(plan.id, plan.fingerprint);
  expect(applied.status).toBe('complete');
  expect(gateway.writes).toHaveLength(2);
  expect((await service.apply(plan.id, plan.fingerprint)).status).toBe('complete');
  expect(gateway.writes).toHaveLength(2);
  const fresh = await service.calculate('BR', emptyScenario());
  expect(fresh.result.changes).toHaveLength(0);
  expect((await service.load('BR')).snapshot.equipment[0].downtime).toEqual([{ start: 0, end: 180 }]);
});
it('refuses stale input, including property changes that do not update Jira updatedAt', async () => {
  const { service, store, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  const issue = await gateway.readIssue('BR-101');
  issue.summary = 'Changed externally';
  await store.set('issue:BR-101', issue);
  await expect(service.apply(plan.id, plan.fingerprint)).rejects.toMatchObject({ code: 'STALE_PLAN' });
  expect(gateway.writes).toEqual([]);
});
it('does not return cached plans or history when issue access is revoked', async () => {
  const { service, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  gateway.deniedReads.add('BR-103');
  await expect(service.getPlan(plan.id)).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  await expect(service.history('BR')).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  await expect(service.apply(plan.id, plan.fingerprint)).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  expect(gateway.writes).toEqual([]);
});
it('binds plans to the invoking actor and exact confirmed fingerprint', async () => {
  const { service, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  await expect(service.apply(plan.id, 'tampered')).rejects.toMatchObject({ code: 'CONFIRMATION_MISMATCH' });
  gateway.actorId = 'another-user';
  await expect(service.getPlan(plan.id)).rejects.toMatchObject({ code: 'PLAN_UNAVAILABLE' });
});
it('preflights every target permission before writing anything', async () => {
  const { service, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  gateway.deniedEdits.add('BR-102');
  await expect(service.apply(plan.id, plan.fingerprint)).rejects.toMatchObject({ code: 'EDIT_DENIED' });
  expect(gateway.writes).toEqual([]);
});
it('reports partial failure and retries only unfinished writes', async () => {
  const { service, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  gateway.failWriteKey = 'BR-102';
  const partial = await service.apply(plan.id, plan.fingerprint);
  expect(partial.status).toBe('partial');
  expect(partial.operations.map((o) => o.status)).toEqual(['verified', 'failed']);
  gateway.failWriteKey = null;
  const retried = await service.apply(plan.id, plan.fingerprint);
  expect(retried.status).toBe('complete');
  expect(gateway.writes).toEqual(['BR-101', 'BR-102']);
});
it('rejects concurrent apply and expired plans', async () => {
  const { service, store } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  await store.withLock('project:BR', async () => {
    await expect(service.apply(plan.id, plan.fingerprint)).rejects.toMatchObject({ code: 'BUSY' });
  });
  plan.expiresAt = '2020-01-01T00:00:00Z';
  await store.set('plan:' + plan.id, plan);
  await expect(service.apply(plan.id, plan.fingerprint)).rejects.toMatchObject({ code: 'PLAN_EXPIRED' });
});
it('never claims successful application after a corrupted read-back', async () => {
  const { service, gateway } = await localService(new MemoryStore()),
    plan = await service.calculate('BR', sampleOutage());
  gateway.writeSchedule = async () => {};
  const r = await service.apply(plan.id, plan.fingerprint);
  expect(r.status).toBe('failed');
  expect(r.operations[0].message).toMatch(/exact schedule/);
});

it('rechecks original issue permissions even after a test is removed from the current lab', async () => {
  const { service, gateway } = await localService(new MemoryStore());
  const plan = await service.calculate('BR', sampleOutage());
  await service.apply(plan.id, plan.fingerprint);
  const { snapshot } = await service.load('BR');
  snapshot.jobs = snapshot.jobs.filter((j) => j.issueKey !== 'BR-102');
  await service.configure(snapshot, snapshot.version);
  gateway.deniedReads.add('BR-102');
  await expect(service.getPlan(plan.id)).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  await expect(service.history('BR')).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
});
it('rejects a scenario selected against stale lab data before solving', async () => {
  const { service, gateway, store } = await localService(new MemoryStore());
  const { snapshot } = await service.load('BR');
  const issue = await gateway.readIssue('BR-101');
  issue.summary = 'Edited elsewhere';
  await store.set('issue:BR-101', issue);
  await expect(service.calculate('BR', sampleOutage(), snapshot.version)).rejects.toMatchObject({
    code: 'STALE_INPUT',
  });
});
it('does not duplicate sample issues after a creation succeeds but its response is lost', async () => {
  const store = new MemoryStore(),
    gateway = new LocalGateway(store),
    service = new PlannerService(gateway, store, 'local');
  const original = gateway.createSampleIssue.bind(gateway);
  let attempts = 0;
  gateway.createSampleIssue = async (projectKey, summary) => {
    attempts++;
    await original(projectKey, summary);
    throw new Error('Connection lost after creation');
  };
  await expect(service.seed('BR')).rejects.toThrow('Connection lost');
  await expect(service.seed('BR')).rejects.toMatchObject({ code: 'SEED_UNCERTAIN' });
  expect(attempts).toBe(1);
  expect(await gateway.searchIssues('BR')).toHaveLength(1);
  expect(await store.get('workspace:BR')).toBeUndefined();
});
it('rejects externally changed schedule duration instead of silently planning with a different duration', async () => {
  const { service, gateway, store } = await localService(new MemoryStore());
  const plan = await service.calculate('BR', sampleOutage());
  await service.apply(plan.id, plan.fingerprint);
  const issue = await gateway.readIssue('BR-101');
  issue.schedule!.duration = 120;
  await store.set('issue:BR-101', issue);
  await expect(service.load('BR')).rejects.toMatchObject({ code: 'SCHEDULE_MISMATCH' });
});
