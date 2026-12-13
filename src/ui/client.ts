import { AppError } from '../service/contracts';
import type { PlannerService } from '../service/planner';
export interface Client {
  mode: 'local' | 'forge';
  issuePanel: boolean;
  call<T>(name: string, payload?: Record<string, unknown>): Promise<T>;
  openIssue(key: string): Promise<void>;
}
export async function createClient(preview = false): Promise<Client> {
  if (preview || window.self === window.top) {
    const { localService, MemoryStore } = await import('../adapters/local'),
      { service, gateway } = await localService(preview ? new MemoryStore() : undefined);
    return {
      mode: 'local',
      issuePanel: false,
      openIssue: async () => {},
      call: async <T>(name: string, p: Record<string, any> = {}) => {
        if (preview && !['bootstrap', 'load', 'calculate', 'preview'].includes(name))
          throw new AppError('PREVIEW_ONLY', 'This temporary example cannot save or apply changes.');
        if (name === 'searchIssues') return gateway.searchIssues(p.projectKey) as Promise<T>;
        const args: Record<string, any[]> = {
          bootstrap: [],
          load: [p.projectKey],
          configure: [p.snapshot, p.expectedVersion],
          seed: [p.projectKey],
          calculate: [p.projectKey, p.scenario, p.expectedVersion],
          preview: [p.id],
          apply: [p.id, p.fingerprint],
          history: [p.projectKey],
          getPlan: [p.id],
        };
        const method = service[name as keyof PlannerService];
        if (typeof method !== 'function' || !args[name])
          throw new AppError('UNKNOWN_ACTION', 'Unknown application action.');
        return (method as (...args: any[]) => Promise<T>).apply(service, args[name]);
      },
    };
  }
  const { invoke, view, router } = await import('@forge/bridge');
  const context = await view.getContext();
  return {
    mode: 'forge',
    issuePanel: context.moduleKey === 'benchrescue-schedule',
    openIssue: async (key) => {
      await router.open(`/browse/${key}`);
    },
    call: async <T>(name: string, payload = {}) => {
      const raw = await invoke<{ ok: boolean; data: T; code?: string; message?: string }>(name, payload);
      const response = 'body' in raw ? raw.body : raw;
      if (!response.ok)
        throw new AppError(
          response.code ?? 'REQUEST_FAILED',
          response.message ?? 'The request could not be completed.',
        );
      return response.data;
    },
  };
}
