import type { EventRecord, IssueRecord } from '../store/records.js';
import type { Transaction } from '../store/store.js';
import { assertMove, type IssueState } from './states.js';

export const RULE_VERSION = '1';
export const AGENT = 'agent';

export const eventId = (event: EventRecord) => `${event.issueId}_${String(event.issueVersion).padStart(5, '0')}`;

/** Every change raises the version, so an old approval can be refused. */
export const touch = (issue: IssueRecord, at: Date): IssueRecord => ({ ...issue, version: issue.version + 1, updatedAt: at.toISOString() });

export const eventOf = (issue: IssueRecord, what: string, from: IssueState | null, by = AGENT): EventRecord => ({
  issueId: issue.id, issueVersion: issue.version, at: issue.updatedAt, by, what, from, to: issue.state, ruleVersion: RULE_VERSION,
});

/** Changes an issue and writes its history in the same step. A move that skips a state is refused. */
export function change(
  transaction: Transaction, issue: IssueRecord, at: Date, what: string,
  { by, ...changes }: Partial<IssueRecord> & { by?: string } = {},
): IssueRecord {
  if (changes.state && changes.state !== issue.state) assertMove(issue.state, changes.state);
  const next = touch({ ...issue, ...changes }, at);
  const event = eventOf(next, what, issue.state, by);
  transaction.put('issues', next.id, next);
  transaction.put('events', eventId(event), event);
  return next;
}
