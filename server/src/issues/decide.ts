import type { AuditResult } from '../audit/types.js';
import { stateFor } from './describe.js';
import type { IssueState } from './states.js';
import type { Finding } from '../audit/types.js';
import type { Note } from '../store/records.js';
import { isCharge, keyOf, openFindings, withEvidence, type Position } from './positions.js';

export interface ReplyFacts {
  /** What this reply says about each problem. Empty when it says nothing clear. */
  fresh: Position[];
  /** False when the email was about something else, such as another bill. */
  expected: boolean;
  /** We already thanked them and asked for a bill with this total. */
  thanked: boolean;
}

export interface NextStep {
  state: IssueState;
  note: Note | null;
}

/**
 * Decides where an issue goes after its bill was checked. The checks come first.
 * What the trucking company says can only change who is asked next: a reply alone
 * never makes a bill OK to pay.
 */
export function decideNext(input: {
  state: IssueState;
  note: Note | null;
  before: Finding[];
  result: AuditResult;
  positions: Position[];
  /** False when a new version of the bill is being checked. */
  sameBill: boolean;
  reply: ReplyFacts | null;
}): NextStep {
  const { state, note, before, result, positions, sameBill, reply } = input;
  const plain: NextStep = { state: stateFor(result.decision), note: null };
  const open = openFindings(result.findings);
  const { decision } = result;
  // A person looks at these first, and may then write to the trucking company.
  const held = decision.action === 'ASK_PERSON' && (decision.reason === 'CHARGE_TOO_LOW' || decision.reason === 'WAITING_FEE');
  if (open.length === 0 || !(decision.action === 'DISPUTE' || decision.action === 'ASK_FOR_PROOF' || held)) return plain;

  if (withEvidence(result.findings, positions).length > 0) return { state: 'NEEDS_PERSON', note: 'EVIDENCE' };
  if (!sameBill) return plain;
  // A person put it on hold, so only a person or a correct bill takes it off.
  if (state === 'NEEDS_PERSON' && note) return { state, note };

  const isWaiting = state === 'WAITING_FOR_REPLY' || state === 'READING_REPLY';
  const unclear = reply !== null && reply.expected && reply.fresh.length === 0;
  const now = open.map(keyOf);
  const earlier = openFindings(before).map(keyOf);
  const newProblem = now.some((key) => !earlier.includes(key));
  const settledOne = earlier.some((key) => !now.includes(key));
  if (!isWaiting) return unclear && !newProblem && !settledOne ? { state: 'NEEDS_PERSON', note: 'UNCLEAR_REPLY' } : plain;

  const wait: NextStep = { state: 'WAITING_FOR_REPLY', note: null };
  const fresh = (reply?.fresh ?? []).filter(({ key }) => now.includes(key));
  if (newProblem || fresh.some(({ they }) => they === 'DISAGREE')) return plain;
  if (fresh.length > 0) {
    const allAgreed = now.every((key) => positions.some((position) => position.key === key && position.they === 'AGREE'));
    if (!allAgreed) return plain;
    return held || reply?.thanked || !open.some(isCharge) ? wait : plain;
  }
  return settledOne || !unclear ? wait : { state: 'NEEDS_PERSON', note: 'UNCLEAR_REPLY' };
}
