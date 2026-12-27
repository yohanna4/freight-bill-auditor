import { describe, expect, it } from 'vitest';
import { describeLast, problems } from './agent-status';

describe('the state of the agent, in words', () => {
  it('says what happened last and what waits', () => {
    const status = { gmail: { status: 'CONNECTED' as const, address: null }, doing: null, lastErrors: [], manyRejected: false, lastCheckAt: new Date().toISOString() };
    expect(describeLast({ ...status, lastRead: 0, emailsWaitingToBeRead: 1, nextToRead: 'Bill 1', oldestWaitingAt: null, demo: false })).toBe('Last check just now: no emails were read. “Bill 1” is waiting to be read.');
    expect(describeLast({ ...status, lastRead: 2, emailsWaitingToBeRead: 3, nextToRead: 'Bill 1', oldestWaitingAt: null, demo: false })).toBe('Last check just now: 2 emails were read. “Bill 1” and 2 more are waiting to be read.');
  });
  it('warns when checks have stopped', () => {
    const now = Date.parse('2026-12-26T12:00:00Z');
    const status = { doing: null, lastRead: 0, nextToRead: null, gmail: { status: 'CONNECTED' as const, address: null }, lastErrors: [], manyRejected: false, emailsWaitingToBeRead: 0, oldestWaitingAt: null, demo: false };
    expect(problems({ ...status, lastCheckAt: '2026-12-26T10:31:00Z' }, now)).toEqual([]);
    expect(problems({ ...status, lastCheckAt: '2026-12-26T10:29:00Z' }, now)[0]?.text).toMatch(/check is late/);
    expect(problems({ ...status, lastCheckAt: '2026-12-26T11:59:00Z', oldestWaitingAt: '2026-12-26T09:00:00Z' }, now)[0]?.text).toMatch(/2 hours/);
    expect(problems({ ...status, lastCheckAt: '2026-12-26T11:59:00Z', manyRejected: true }, now)[0]?.text).toMatch(/could not be confirmed/);
  });
  it('says when Gemini refuses the key, instead of promising to try again', () => {
    const status = { doing: null, lastRead: 0, nextToRead: null, gmail: { status: 'CONNECTED' as const, address: null }, manyRejected: false, emailsWaitingToBeRead: 1, oldestWaitingAt: null, demo: false, lastCheckAt: new Date().toISOString() };
    const said = (code: string) => problems({ ...status, lastErrors: [code] }).map(({ text }) => text);
    expect(said('GEMINI_401')).toEqual([expect.stringMatching(/refused the key/)]);
    expect(said('GEMINI_404')).toEqual([expect.stringMatching(/model name/)]);
    expect(said('GEMINI_BUSY')).toEqual([expect.stringMatching(/will try again/)]);
  });
});
