export type IssueState =
  | 'NEW'
  | 'CHECKING'
  | 'EMAIL_READY'
  | 'WAITING_FOR_REPLY'
  | 'READING_REPLY'
  | 'NEEDS_PERSON'
  | 'OK_TO_PAY'
  | 'STOPPED';

/**
 * The arrows in section 5.1 of the design. EMAIL_READY -> CHECKING is for a
 * corrected bill or proof that arrives before the email is approved, which
 * makes the draft out of date (section 6.4).
 */
const MOVES: Record<IssueState, readonly IssueState[]> = {
  NEW: ['CHECKING', 'NEEDS_PERSON'],
  CHECKING: ['OK_TO_PAY', 'STOPPED', 'EMAIL_READY', 'NEEDS_PERSON'],
  EMAIL_READY: ['WAITING_FOR_REPLY', 'NEEDS_PERSON', 'CHECKING'],
  WAITING_FOR_REPLY: ['READING_REPLY', 'NEEDS_PERSON'],
  READING_REPLY: ['WAITING_FOR_REPLY', 'CHECKING', 'NEEDS_PERSON'],
  NEEDS_PERSON: ['CHECKING'],
  OK_TO_PAY: [],
  STOPPED: [],
};

export const isFinished = (state: IssueState) => state === 'OK_TO_PAY' || state === 'STOPPED';

export const ISSUE_STATES = Object.keys(MOVES) as IssueState[];

export const canMove = (from: IssueState, to: IssueState) => MOVES[from].includes(to);

export function assertMove(from: IssueState, to: IssueState): void {
  if (!canMove(from, to)) throw new Error(`An issue cannot move from ${from} to ${to}`);
}

export const ISSUE_ID = /^FB-\d{1,9}$/;
