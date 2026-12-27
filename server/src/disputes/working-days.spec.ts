import { describe, expect, it } from 'vitest';
import { addWorkingDays, workingDaysSince } from './working-days.js';

describe('working days', () => {
  it('counts working days only', () => {
    const day = (from: string, days: number) => addWorkingDays(new Date(`${from}T15:00:00Z`), days).toISOString().slice(0, 10);
    expect([day('2026-12-26', 2), day('2026-12-24', 2), day('2026-12-21', 4), day('2026-12-26', 6)]).toEqual(['2026-12-29', '2026-12-28', '2026-12-25', '2027-01-04']);
    expect(workingDaysSince(new Date('2026-12-25T15:00:00Z'), new Date('2026-12-28T14:59:00Z'))).toBe(0);
    expect(workingDaysSince(new Date('2026-12-25T15:00:00Z'), new Date('2026-12-28T15:00:00Z'))).toBe(1);
  });
});
