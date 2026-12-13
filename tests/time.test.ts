import { expect, it } from 'vitest';
import { localToIso } from '../src/ui/DataEditor';
it('converts configured local time independently of the machine timezone', () => {
  expect(localToIso('2026-12-14T09:00', 'Asia/Almaty')).toBe('2026-12-14T04:00:00Z');
});
it('rejects ambiguous or nonexistent DST times instead of silently choosing a different shift', () => {
  expect(() => localToIso('2026-03-08T02:30', 'America/New_York')).toThrow();
  expect(() => localToIso('2026-11-01T01:30', 'America/New_York')).toThrow();
});
