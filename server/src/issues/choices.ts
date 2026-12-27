import { formatCents } from '../audit/money.js';
import { UNKNOWN_CARRIER } from './bill-reading/to-bill.js';
import { pendingQuestion } from './positions.js';
import type { BillRecord, IssueRecord } from '../store/records.js';

export function questionText(issue: IssueRecord): string | null {
  const question = issue.state === 'NEEDS_PERSON' ? pendingQuestion(issue.findings, issue.positions ?? []) : null;
  if (!question) return null;
  const { type, name, billedCents } = question.finding;
  const amount = formatCents(billedCents);
  if (type === 'TRIP_PRICE_WRONG') return `Did you agree to a trip price of ${amount}?`;
  return type === 'FEE_WRONG' ? `Did you agree to pay ${amount} for "${name}"?` : `Did you agree to this ${amount} charge for "${name}"?`;
}

/** True when the bill is fine to compare, but nobody saved what was agreed for its load. */
export const needsPrice = (issue: IssueRecord, bill: BillRecord | null | undefined): bill is BillRecord =>
  issue.state === 'NEEDS_PERSON' && issue.decision?.action === 'ASK_SHIPPING_STAFF' && Boolean(bill) && bill?.carrierId !== UNKNOWN_CARRIER;

export const CHOICES = ['PAY_AGREED', 'PAY_BILLED', 'WRITE_EMAIL', 'MORE_TIME', 'WAS_SENT', 'AGREED', 'NOT_AGREED'] as const;
export type Choice = (typeof CHOICES)[number];

/** What a person may choose for a held bill. The agreed amount must be known to be offered. */
export function choicesFor(issue: IssueRecord): Choice[] {
  if (issue.state !== 'NEEDS_PERSON') return [];
  // One question at a time. The agent goes on by itself after the answer.
  if (questionText(issue)) return ['AGREED', 'NOT_AGREED'];
  const knownCompany = issue.billId !== null && issue.expected !== null && issue.note !== 'NO_ADDRESS';
  const canWrite = knownCompany && issue.findings.some((finding) => finding.status === 'OPEN');
  return [
    ...(issue.note === 'SEND_UNCLEAR' ? ['WAS_SENT' as const] : []),
    ...(canWrite ? ['WRITE_EMAIL' as const] : []),
    ...(knownCompany && issue.note !== 'MORE_TIME' ? ['MORE_TIME' as const] : []),
    ...(issue.expected ? ['PAY_AGREED' as const] : []),
    'PAY_BILLED',
  ];
}
