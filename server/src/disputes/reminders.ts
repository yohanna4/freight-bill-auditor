import type { IssueRecord, OutgoingRecord } from '../store/records.js';
import { addWorkingDays } from './working-days.js';

/** Section 5.5 of the design, in working days without a reply. */
const REMIND_AFTER = [2, 4];
const HAND_OVER_AFTER = 6;

export type ReminderStep = { kind: 'WAIT'; until: Date; next: 'REMINDER' | 'PERSON' } | { kind: 'REMIND'; number: number } | { kind: 'HAND_OVER' };

export const waitingSince = (issue: IssueRecord) => new Date(issue.waitingSince ?? issue.updatedAt);

export function reminderStep(issue: IssueRecord, emails: OutgoingRecord[], now: Date): ReminderStep {
  const since = waitingSince(issue);
  const handOver = addWorkingDays(since, HAND_OVER_AFTER);
  if (now >= handOver) return { kind: 'HAND_OVER' };
  const sent = emails.filter((email) => email.kind === 'REMINDER' && email.status === 'SENT' && email.sentAt && new Date(email.sentAt) >= since);
  const after = REMIND_AFTER[sent.length];
  if (after === undefined) return { kind: 'WAIT', until: handOver, next: 'PERSON' };
  const last = sent.map((email) => email.sentAt!).sort().at(-1);
  const due = addWorkingDays(since, after);
  // An approval can come late, so two reminders never go out on the same day.
  const spaced = last ? addWorkingDays(new Date(last), 1) : due;
  const until = spaced > due ? spaced : due;
  if (now >= until) return { kind: 'REMIND', number: sent.length + 1 };
  return until < handOver ? { kind: 'WAIT', until, next: 'REMINDER' } : { kind: 'WAIT', until: handOver, next: 'PERSON' };
}
