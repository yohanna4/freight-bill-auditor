import { formatCents } from '../audit/money.js';
import type { Finding } from '../audit/types.js';
import { isCurrent, isOpen } from '../disputes/outgoing.js';
import { reminderStep } from '../disputes/reminders.js';
import { workingDaysSince } from '../disputes/working-days.js';
import { isCharge, pendingQuestion } from '../issues/positions.js';
import { evidenceFiles } from '../replies/reading.js';
import type { BillRecord, EmailRecord, IssueRecord, Note, OutgoingRecord } from '../store/records.js';
import { choicesFor, needsPrice, questionText } from '../issues/choices.js';
import { describeShort, type Label } from '../issues/describe.js';
import type { IssueState } from '../issues/states.js';

export type Group = 'YOU' | 'AGENT' | 'DONE';

export interface IssueSummary {
  id: string;
  group: Group;
  title: string;
  carrierName: string;
  label: Label;
  /** One line for the card: why this bill is here, or what is happening with it. */
  about: string;
  next: string;
  loadNumber: string | null;
  savedCents: number;
  updatedAt: string;
  /** When the agent acts next by itself: a reminder, or handing the bill to a person. */
  nextAction: { kind: 'REMINDER' | 'PERSON'; at: string } | null;
  /** Full working days this has waited for a person. */
  daysWaiting: number;
  steps: Step[];
  /** What a person has to do now: approve an email, answer a question, or decide. null when it is not their turn. */
  task: 'APPROVE' | 'ANSWER' | 'DECIDE' | null;
}

const GROUPS: Record<IssueState, Group> = {
  NEW: 'AGENT', CHECKING: 'AGENT', EMAIL_READY: 'AGENT', WAITING_FOR_REPLY: 'AGENT', READING_REPLY: 'AGENT',
  NEEDS_PERSON: 'YOU', OK_TO_PAY: 'DONE', STOPPED: 'DONE',
};

/** Money kept: a stopped duplicate, a corrected bill, or a bill cleared for the agreed amount only. */
export function savedCents(issue: IssueRecord, bills: BillRecord[]): number {
  const versions = [...bills].sort((a, b) => a.version - b.version);
  const [first, last] = [versions[0], versions.at(-1)];
  if (!first || !last) return 0;
  if (issue.state === 'STOPPED') return last.totalCents;
  if (issue.state !== 'OK_TO_PAY') return 0;
  const payable = issue.resolution?.amountCents ?? last.totalCents;
  return Math.max(0, first.totalCents - payable);
}

/** The email that belongs to what is on the screen. One that is out of date is not shown. */
export function currentEmail(issue: IssueRecord, emails: OutgoingRecord[]): OutgoingRecord | null {
  const email = emails.find((item) => item.id === issue.outgoingId);
  if (!email || email.status === 'CANCELLED') return null;
  return isOpen(email) && !isCurrent(email, issue) ? null : email;
}

const NOTES: Record<Note, { next: string; why: string | null }> = {
  REJECTED: { next: 'You rejected the email. On hold until you decide', why: null },
  SEND_UNCLEAR: {
    next: 'Check if the email was sent',
    why: 'Sending was interrupted. The agent will not send it again, because it may already have gone out. Look in the Sent folder in Gmail.',
  },
  TWO_ROUNDS: { next: 'Two emails did not settle it. On hold until you decide', why: 'The agent already sent two emails about this bill, so it stopped.' },
  NO_ADDRESS: { next: 'On hold until you decide', why: 'The agent wanted to email this trucking company, but has no address it may write to.' },
  WRITE_EMAIL: { next: 'On hold until you decide', why: null },
  MORE_TIME: { next: 'You asked them for more time. On hold until you decide', why: null },
  EVIDENCE: { next: 'They sent something to support their bill. Look at it, then decide', why: null },
  UNCLEAR_REPLY: { next: 'Their reply is unclear. Read it, then decide', why: 'The agent could not tell what their reply means. You can read it on this page.' },
  NO_REPLY: { next: 'No reply. On hold until you decide', why: 'They have not replied for 6 working days.' },
  BANK_DETAILS: {
    next: 'Their reply mentions changed bank details. Do not use them yet',
    why: 'Fake messages about new bank details are a common way to steal payments. Call them on a number you already have before you act.',
  },
};

function next(issue: IssueRecord, email: OutgoingRecord | null): string {
  const action = issue.decision?.action;
  switch (issue.state) {
    case 'NEW':
    case 'CHECKING':
      return action === 'WAIT_FOR_DIESEL_PRICE' ? 'Waiting for the diesel price' : 'Checking the bill';
    case 'EMAIL_READY':
      if (email?.status === 'DRAFT') return 'Email ready. Read it, then approve or reject';
      if (email?.status === 'READY') return email.approvedBy ? 'Email approved. It goes out at the next check' : 'Email ready. It goes out at the next check';
      if (email?.status === 'SENDING') return 'Sending the email';
      if (issue.note === 'MORE_TIME') return 'Next: ask them for more time';
      return !issue.findings.some(isCharge) ? 'Next: ask them for proof of delivery' : 'Next: ask them for a corrected bill';
    case 'WAITING_FOR_REPLY':
      if (email?.kind === 'REMINDER' && email.status === 'DRAFT') return 'No reply yet. Read the reminder, then approve or reject';
      if (email?.kind === 'REMINDER' && email.status !== 'SENT') return 'A reminder goes out at the next check';
      return email?.kind === 'REMINDER' ? 'Reminder sent. Waiting for their reply' : email?.kind === 'CORRECTION' ? 'Waiting for the corrected bill' : 'Email sent. Waiting for their reply';
    case 'READING_REPLY':
      return 'Reading their reply';
    case 'NEEDS_PERSON':
      if (questionText(issue)) return 'Answer one question so the agent can go on';
      return issue.note ? NOTES[issue.note].next : 'Look at the problem, then choose what to do';
    case 'STOPPED':
      return 'Second bill stopped';
    case 'OK_TO_PAY':
      if (issue.resolution) return `OK to pay. Decided by ${issue.resolution.by}`;
      return (issue.findings.some(isCharge) ? 'Tiny difference ignored. ' : '') + 'OK to pay';
  }
}

/** The question, with their words and the documents they sent. */
export function questionFor(issue: IssueRecord, received: EmailRecord[]) {
  const text = questionText(issue);
  const position = text && pendingQuestion(issue.findings, issue.positions ?? [])?.position;
  if (!text || !position) return null;
  const email = received.find(({ id }) => id === position.emailId);
  return { text, quote: position.quote, evidence: email ? evidenceFiles(email).map((file) => ({
    filename: file.filename, text: file.text?.slice(0, 3000) ?? null, emailId: email.id, number: email.attachments.indexOf(file),
  })) : [] };
}

type Who = 'YOU' | 'AGENT' | 'THEM';
interface Step {
  name: string;
  /** Whose job it is: a person here, the agent, or the trucking company. */
  by: Who;
  status: 'DONE' | 'NOW' | 'LATER';
}

/** The whole path of a bill. Steps that already happened stay on it, so a finished bill still shows how it got there. */
function steps(issue: IssueRecord, emails: OutgoingRecord[]): Step[] {
  const plan = (names: [string, Who][], current: number): Step[] =>
    names.map(([name, by], index) => ({ name, by, status: index < current ? 'DONE' : index === current ? 'NOW' : 'LATER' }));
  const asked = emails.filter(({ kind, status }) => status === 'SENT' && kind !== 'REMINDER' && kind !== 'MORE_TIME');
  const aboutCharges = issue.findings.length > 0 ? issue.findings.some(isCharge) : asked.some(({ kind }) => kind !== 'PROOF');
  const start: [string, Who] = ['Check the bill', 'AGENT'];
  const answer: [string, Who] = [aboutCharges ? 'Get the corrected bill' : 'Get proof of delivery', 'THEM'];
  const decide: [string, Who] = ['You decide', 'YOU'];
  const end: [string, Who] = ['Mark OK to pay', 'AGENT'];
  const sent: [string, Who][] = asked.length > 0 ? [['Send the email', asked.some(({ approvedBy }) => approvedBy) ? 'YOU' : 'AGENT']] : [];
  switch (issue.state) {
    case 'NEW':
    case 'CHECKING':
      return sent.length > 0 ? plan([start, ...sent, answer, end], 2) : plan([start, end], 0);
    case 'EMAIL_READY':
      return plan([start, [sent.length > 0 ? 'Send the next email' : 'Send the email', currentEmail(issue, emails)?.status === 'DRAFT' ? 'YOU' : 'AGENT'], answer, end], 1);
    case 'WAITING_FOR_REPLY':
    case 'READING_REPLY':
      return plan([start, ...(sent.length > 0 ? sent : [['Send the email', 'AGENT'] as [string, Who]]), answer, end], 2);
    case 'NEEDS_PERSON':
      return plan([start, ...sent, decide, end], 1 + sent.length);
    case 'STOPPED':
      return plan([start, ['Stop the second bill', 'AGENT']], 2);
    case 'OK_TO_PAY':
      return plan([start, ...sent, ...(issue.resolution ? [decide] : sent.length > 0 ? [answer] : []), end], 4);
  }
}

/** What the card of a bill says. A finished bill says what came out of it. Until then it names the problem. */
function card(issue: IssueRecord, group: Group, email: OutgoingRecord | null, saved: number): { label: Label; about: string } {
  const { text, tone, reason } = describeShort(issue.decision, issue.findings);
  if (group === 'DONE') {
    const by = issue.resolution ? `Decided by ${issue.resolution.by}` : null;
    if (saved > 0) return { label: { text: `Saved ${formatCents(saved)}`, tone: 'GREEN' }, about: by ?? (issue.state === 'STOPPED' ? reason : 'OK to pay') };
    return { label: { text: issue.state === 'STOPPED' ? 'Second bill stopped' : 'OK to pay', tone: 'GRAY' }, about: by ?? reason };
  }
  const news = group === 'AGENT' || issue.note !== null || questionText(issue) !== null || email?.kind === 'REMINDER';
  return { label: { text, tone }, about: news ? next(issue, email) : reason };
}

export function summarise(issue: IssueRecord, bills: BillRecord[], emails: OutgoingRecord[], now: Date): IssueSummary {
  const email = currentEmail(issue, emails);
  const group = email?.status === 'DRAFT' ? 'YOU' : GROUPS[issue.state];
  const saved = savedCents(issue, bills);
  const step = issue.state === 'WAITING_FOR_REPLY' && group === 'AGENT' ? reminderStep(issue, emails, now) : null;
  return {
    nextAction: step?.kind === 'WAIT' ? { kind: step.next, at: step.until.toISOString() } : null,
    daysWaiting: group === 'YOU' ? workingDaysSince(new Date(issue.updatedAt), now) : 0,
    id: issue.id, group, title: issue.title, carrierName: issue.carrierName, ...card(issue, group, email, saved), next: next(issue, email),
    loadNumber: issue.loadNumber, savedCents: saved, updatedAt: issue.updatedAt,
    steps: steps(issue, emails),
    task: group !== 'YOU' ? null : email?.status === 'DRAFT' ? 'APPROVE' : questionText(issue) ? 'ANSWER' : 'DECIDE',
  };
}

/** Why a charge is wrong, in one short line. The amounts and the fuel calculation are shown beside it. */
function explainCharge(finding: Finding, issue: IssueRecord): string {
  if (finding.status === 'RECORDED') return 'Too small to raise.';
  switch (finding.type) {
    case 'FEE_NOT_AGREED':
      return 'No record that you agreed to this fee.';
    case 'FUEL_WRONG': {
      if (!issue.expected?.fuelCalculation) return 'Fuel is already part of the agreed trip price.';
      const causes = {
        PREVIOUS_WEEK_PRICE: 'They used the previous week\'s diesel price.',
        BASE_PRICE_NOT_SUBTRACTED: 'They did not subtract the base price of diesel.',
        RATE_NOT_ROUNDED: 'They did not round the price per mile.',
      };
      return finding.cause ? causes[finding.cause] : 'This does not match the diesel price at pickup.';
    }
    default:
      return 'This is not the amount you agreed.';
  }
}

/** Everything a person should know that is not about one charge. */
function why(issue: IssueRecord): string[] {
  const { decision } = issue;
  const note = issue.state === 'NEEDS_PERSON' && issue.note ? NOTES[issue.note].why : null;
  if (issue.findings.length > 0) {
    const proof = issue.findings.filter((finding) => !isCharge(finding))
      .map(({ type }) => (type === 'PROOF_MISSING' ? 'Nothing shows that the load was delivered.' : 'The proof of delivery does not match this load.'));
    return [...(note ? [note] : []), ...proof];
  }
  switch (decision?.action) {
    case 'OK_TO_PAY':
      return ['Everything matches what you agreed, and the load was delivered.'];
    case 'STOP_DUPLICATE':
      return ['This load was already billed for the same amount, with another bill number. Pay only the first bill.'];
    case 'WARN_ALREADY_CLEARED':
      return ['An earlier bill for this load was already OK to pay, and it may be paid. Check before paying anything more.'];
    case 'WAIT_FOR_DIESEL_PRICE':
      return ['The diesel price for the pickup date is not available yet. The agent does not guess.'];
    case 'ASK_SHIPPING_STAFF':
      return ['Ask your shipping staff whether they booked this load, and for what price.'];
    default:
      return [`${issue.title}. Open the original and check it by hand.`];
  }
}

/** One row for each charge, so the app shows amounts and never calculates them. */
function chargeRows(issue: IssueRecord, bill: BillRecord | undefined) {
  if (!bill || !issue.expected) return null;
  const findings = issue.findings.filter(isCharge);
  const names = { TRIP: 'Trip price', FUEL: 'Fuel', FEE: '' };
  const rows = bill.charges.map((charge) => {
    const finding = findings.find((item) => item.source.text.split('\n').includes(charge.sourceText));
    return {
      name: names[charge.kind] || charge.name.replace(/[\s.]+$/, ''),
      agreedCents: finding ? finding.agreedCents : charge.amountCents,
      billedCents: finding ? finding.billedCents : charge.amountCents,
      differenceCents: finding?.differenceCents ?? 0,
      reason: finding ? explainCharge(finding, issue) : null,
    };
  });
  // The same charge listed twice has one finding with both lines, so it is shown once.
  const unique = rows.filter((row, index) => row.reason === null || rows.findIndex((other) => other.name === row.name) === index);
  const missing = findings.filter((finding) => finding.source.text === '')
    .map((finding) => ({
      name: finding.name, agreedCents: finding.agreedCents, billedCents: finding.billedCents, differenceCents: finding.differenceCents, reason: explainCharge(finding, issue),
    }));
  return [...unique, ...missing];
}

/**
 * Where the bill on this page was printed. Its id ends with the document's number: 0 is the
 * email itself and 1 is the first file with text. After that comes its place in a shared document.
 */
function sourceOf(bill: BillRecord | undefined, received: EmailRecord[]) {
  const email = bill && received.find(({ id }) => id === bill.emailId);
  if (!email) return null;
  const document = Number(bill.id.slice(email.id.length + 1).split('-')[0]);
  const readable = email.attachments.flatMap(({ filename, text }, number) => (text === null ? [] : [{ number, filename }]));
  return { emailId: email.id, file: readable[document - 1] ?? null, several: new Set(email.issueIds).size > 1 };
}

export function detail(issue: IssueRecord, bills: BillRecord[], emails: OutgoingRecord[], received: EmailRecord[], now: Date) {
  const email = currentEmail(issue, emails);
  const bill = bills.find((item) => item.id === issue.billId);
  const agreedCents = issue.expected?.totalCents ?? null;
  // An amount that was not confirmed is not shown as if it were a fact.
  const billedCents = bill && (agreedCents !== null || issue.state === 'STOPPED') ? bill.totalCents : null;
  return {
    ...summarise(issue, bills, emails, now),
    version: issue.version,
    state: issue.state,
    agreedCents,
    billedCents,
    differenceCents: agreedCents !== null && billedCents !== null ? billedCents - agreedCents : null,
    why: why(issue),
    charges: chargeRows(issue, bill),
    billNumber: bill?.billNumber ?? null,
    /** The bill to open. Without a file, it was typed in the email. null when no bill could be read. */
    source: sourceOf(bill, received),
    choices: choicesFor(issue),
    question: questionFor(issue, received),
    /** Set when a person can enter the agreed price. The fees are the ones on the bill. */
    askPrice: needsPrice(issue, bill)
      ? { fees: bill.charges.filter(({ kind }) => kind === 'FEE').map(({ name, amountCents }) => ({ name: name.replace(/[\s.]+$/, ''), amountCents })) }
      : null,
    /** The email that is waiting to go out, if any. */
    draft: email && isOpen(email)
      ? { kind: email.kind, to: email.to, subject: email.subject, body: email.body, needsApproval: email.status === 'DRAFT', approvedBy: email.approvedBy }
      : null,
    resolution: issue.resolution ?? null,
  };
}
