import type { Scenario, Snapshot } from './model';
import { outageImpact } from './solver';

export type MoveScope = 'all' | 'direct' | 'chain';

// A policy is a view over the coordinator's manual locks. Materialize the extra
// locks only for the current outage. The solver, validator and stored proposal
// all receive the same ordinary Scenario and never have to interpret a UI flag.
export function scopeScenario(s: Snapshot, draft: Scenario, scope: MoveScope): Scenario {
  if (scope === 'all' || !draft.outages.length) return draft;
  const { direct, downstream } = outageImpact(s, draft);
  const allowed = new Set(scope === 'chain' ? [...direct, ...downstream] : direct);
  const held = new Set(draft.frozenJobIds);
  for (const job of s.jobs) if (!allowed.has(job.id) && !job.frozen) held.add(job.id);
  return { ...draft, frozenJobIds: [...held] };
}
