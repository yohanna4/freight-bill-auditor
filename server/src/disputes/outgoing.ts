import type { IssueRecord, OutgoingRecord } from '../store/records.js';

/** Written, but not on its way yet. */
export const isOpen = (email: OutgoingRecord) => email.status === 'DRAFT' || email.status === 'READY';

/** True while an open email still fits its issue. Any change to the issue makes it out of date. */
export const isCurrent = (email: OutgoingRecord, issue: IssueRecord) =>
  isOpen(email) && email.issueVersion === issue.version && issue.state === (email.kind === 'REMINDER' ? 'WAITING_FOR_REPLY' : 'EMAIL_READY');
