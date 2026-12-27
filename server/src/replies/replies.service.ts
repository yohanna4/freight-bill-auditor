import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../config/config.js';
import { containsReference, squash } from '../audit/confirm.js';
import { feeKey } from '../audit/repeats.js';
import type { Agreement, ChargeFinding } from '../audit/types.js';
import { change } from '../issues/history.js';
import { IssuesService } from '../issues/issues.service.js';
import type { PersonResult } from '../issues/person-result.js';
import { isFinished } from '../issues/states.js';
import { mentionsBankChange, readableDocuments } from '../issues/bill-reading/to-bill.js';
import type { ReplyPoint } from '../reader/gemini-reader.js';
import type { EmailRecord, IssueRecord, Note } from '../store/records.js';
import { safeId, STORE, type Store } from '../store/store.js';
import { aboutFinding, mergePositions, openFindings, pendingQuestion, type Position } from '../issues/positions.js';
import { newText, quotedText } from '../inbox/new-text.js';
import { isAutomaticReply, pointKey, toPositions } from './reading.js';

const said = (positions: Position[], they: Position['they']) => positions.filter((item) => item.they === they).map((item) => item.name).join(', ');

function summary(fresh: Position[]): string {
  const [agree, disagree] = [said(fresh, 'AGREE'), said(fresh, 'DISAGREE')];
  return ['They replied', agree && `They agree about: ${agree}`, disagree && `They disagree about: ${disagree}`].filter(Boolean).join('. ');
}

/** Finds the issue a reply belongs to, and settles each problem in it. Follows section 5.2 of the design. */
@Injectable()
export class RepliesService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(IssuesService) private readonly issues: IssuesService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  /**
   * The open issues this email answers. Empty when it answers none, or when it
   * could be one of several: then a person says which one. It never guesses.
   */
  async match(email: EmailRecord): Promise<IssueRecord[]> {
    const candidates = await this.candidates(email);
    if (candidates.length === 0) return [];
    const [thread, sent] = await Promise.all([
      this.store.list('emails', { threadId: email.threadId }), this.store.list('outbox', { threadId: email.threadId }),
    ]);
    const ids = new Set([...thread.filter(({ id }) => id !== email.id).flatMap((item) => item.issueIds), ...sent.map((item) => item.issueId)]);
    const inThread = candidates.filter((issue) => ids.has(issue.id));
    const namedIn = (text: string) => (issue: IssueRecord) => issue.loadNumber !== null && containsReference(squash(text), issue.loadNumber);
    const written = [newText(email.bodyText), ...email.attachments.map((item) => item.text ?? '')].join('\n');

    // Outside its conversation, only an issue that waits for an answer can be meant.
    const possible = candidates.filter((issue) => inThread.includes(issue) || issue.state === 'WAITING_FOR_REPLY');
    const named = possible.filter(namedIn(written));
    if (inThread.length > 0 && named.length === 0) {
      // They ask about a finished bill from the same conversation, not about the open one.
      const others = await Promise.all([...ids].filter((id) => !inThread.some((issue) => issue.id === id)).map((id) => this.store.get('issues', id)));
      if (others.some((issue) => issue && isFinished(issue.state) && namedIn(written)(issue))) return [];
    }
    if (inThread.length === 1) return candidates.filter((issue) => inThread.includes(issue) || named.includes(issue));
    if (named.length > 0) return named;
    // In a conversation, the subject comes from the first email, so it does not say what this one is about.
    if (inThread.length === 0) return possible.filter(namedIn(email.subject));
    // Two bills can share one conversation. The email they answered says which one is meant.
    const quoted = inThread.filter(namedIn(quotedText(email.bodyText)));
    return quoted.length === 1 ? quoted : [];
  }

  /** Open issues with a bill from this sender. A person can link an email to one of them. */
  async candidates(email: Pick<EmailRecord, 'from'>): Promise<IssueRecord[]> {
    const [senders, bills, issues] = await Promise.all([
      this.store.list('carriers', { email: email.from }), this.store.list('bills'), this.store.list('issues'),
    ]);
    const theirs = new Set(bills.filter((bill) => senders.some(({ id }) => id === bill.carrierId)).map(({ id }) => id));
    return issues.filter((issue) => !isFinished(issue.state) && issue.billId !== null && theirs.has(issue.billId)).sort((a, b) => a.number - b.number);
  }

  /** The person says which bill an email is about. It is read at the next check. */
  async link(emailId: string, issueId: string): Promise<boolean> {
    const email = await this.store.get('emails', emailId);
    if (!canLink(email) || !(await this.candidates(email)).some(({ id }) => id === issueId)) return false;
    return this.store.transaction(async (transaction) => {
      const current = await transaction.get('emails', emailId);
      if (!canLink(current)) return false;
      transaction.put('emails', emailId, { ...current, status: 'TO_READ', reviewReason: null, reading: null, failedReads: 0, replyTo: [issueId] });
      return true;
    });
  }

  /** What Gemini must find an answer to, for every bill the reply is about. */
  async points(issueIds: string[]): Promise<ReplyPoint[]> {
    const issues = await Promise.all(issueIds.map((id) => this.store.get('issues', id)));
    return issues.flatMap((issue) => openFindings(issue?.findings ?? []).map((finding) => ({
      key: pointKey(issue!.id, finding), about: `${issue!.loadNumber ? `Load ${issue!.loadNumber.slice(0, 40)}, ` : ''}${aboutFinding(finding)}`,
    })));
  }

  /** A message about changed bank details is never acted on, so it is not even read by Gemini. */
  asksForBankChange(email: EmailRecord): boolean {
    return mentionsBankChange(readableDocuments(email).map((item) => item.text).join('\n'));
  }

  /** Safe to run again after a crash. Each part checks whether it was already done. */
  async handle(email: EmailRecord): Promise<void> {
    const found = await Promise.all(email.replyTo.map((id) => this.store.get('issues', id)));
    const before = found.map((issue) => {
      if (!issue) throw new Error('ISSUE_MISSING');
      return issue;
    }).filter((issue) => !isFinished(issue.state) || issue.lastReplyId === email.id);
    if (before.length === 0) {
      // It may still hold a new bill for another load.
      if (email.reading?.documents.some((item) => item.type === 'BILL')) return this.issues.handleRead({ ...email, replyTo: [] });
      return this.issues.sendToReview(email);
    }
    const ids = before.map(({ id }) => id);
    if (isAutomaticReply(email.reading)) return this.issues.finish(email, ids);

    const fresh = new Map(before.map((issue) => [issue.id, toPositions(email, issue.id, issue.findings)]));
    for (const id of ids) await this.record(id, email, fresh.get(id)!);
    const taken = await this.issues.takeIn(email, before.length === 1 ? before[0]!.loadNumber : null);
    for (const id of ids) {
      const issue = (await this.store.get('issues', id))!;
      const bill = issue.billId ? await this.store.get('bills', issue.billId) : null;
      // A corrected bill was already checked in full.
      if (isFinished(issue.state) || !bill || bill.emailId === email.id) continue;
      // Saying nothing about this bill is only unclear when the email is not about another one.
      const aboutAnother = taken.issueIds.some((other) => other !== id) || ids.some((other) => other !== id && fresh.get(other)!.length > 0)
        || taken.loadsWithProof.some((load) => load !== issue.loadNumber);
      if (!(await this.issues.recheck(issue, 'Looked at their reply', email.id, { fresh: fresh.get(id)!, expected: !aboutAnother }))) throw new Error('ISSUE_CHANGED');
    }
    const proven = await this.issues.useProofs(email, taken.loadsWithProof, [...ids, ...taken.issueIds]);
    await this.issues.finish(email, [...ids, ...taken.issueIds, ...proven]);
  }

  /** The reply cannot be used, so a person reads it. */
  async hold(email: EmailRecord, note: Extract<Note, 'BANK_DETAILS' | 'UNCLEAR_REPLY'>): Promise<void> {
    const what = note === 'BANK_DETAILS' ? 'Their reply mentions changed bank details, so a person must look' : 'Their reply could not be read, so a person must look';
    await this.store.transaction(async (transaction) => {
      const issues = await Promise.all(email.replyTo.map((id) => transaction.get('issues', id)));
      for (const issue of issues) {
        if (!issue || isFinished(issue.state) || (issue.lastReplyId === email.id && issue.note === note)) continue;
        const emailIds = [...new Set([...issue.emailIds, email.id])];
        change(transaction, issue, this.now(), what, { state: 'NEEDS_PERSON', note, emailIds, lastReplyId: email.id });
      }
      transaction.put('emails', email.id, { ...email, status: 'DONE', issueIds: email.replyTo });
    });
  }

  /** Answers "Did you agree to this?". A yes becomes a new version of the agreement, with the person's name. */
  async answer(issueId: string, version: number, agreed: boolean, person: string): Promise<PersonResult> {
    const result = await this.store.transaction(async (transaction) => {
      const issue = await transaction.get('issues', issueId);
      if (!issue) return 'NOT_FOUND';
      const load = issue.loadNumber ? await transaction.get('loads', safeId(issue.loadNumber)) : null;
      if (issue.version !== version) return 'CHANGED';
      const question = issue.state === 'NEEDS_PERSON' ? pendingQuestion(issue.findings, issue.positions ?? []) : null;
      const agreement = load?.agreements.at(-1);
      if (!question || !load || !agreement) return 'NOT_ALLOWED';

      const { finding, position } = question;
      const staff = agreed ? 'YES' as const : 'NO' as const;
      const positions = (issue.positions ?? []).map((item) => (item.key === position.key ? { ...item, staff, evidence: false } : item));
      const at = this.now();
      if (agreed) {
        const saved = { ...withCharge(agreement, finding), savedAt: at.toISOString(), savedBy: person };
        transaction.put('loads', safeId(load.loadNumber), { ...load, agreements: [...load.agreements, saved] });
      }
      const what = agreed ? `Confirmed that ${finding.name} was agreed` : `Said that ${finding.name} was not agreed`;
      change(transaction, issue, at, what, { by: person, state: 'CHECKING', note: null, positions });
      return 'SAVED';
    });
    if (result === 'SAVED') {
      const issue = await this.store.get('issues', issueId);
      // If this fails, the next check looks at every issue that is still being checked.
      if (issue?.state === 'CHECKING') await this.issues.recheck(issue, 'Checked with the answer').catch(() => false);
    }
    return result;
  }

  private async record(issueId: string, email: EmailRecord, fresh: Position[]): Promise<void> {
    await this.store.transaction(async (transaction) => {
      const issue = await transaction.get('issues', issueId);
      if (!issue || isFinished(issue.state) || issue.lastReplyId === email.id) return;
      change(transaction, issue, this.now(), summary(fresh), {
        ...(issue.state === 'WAITING_FOR_REPLY' && { state: 'READING_REPLY' as const }),
        positions: mergePositions(issue.positions ?? [], fresh), lastReplyId: email.id, emailIds: [...new Set([...issue.emailIds, email.id])],
      });
    });
  }
}

/** Only for emails whose sender was confirmed. */
export const canLink = (email: EmailRecord | null): email is EmailRecord => email?.status === 'REVIEW' && email.reviewReason === 'NOT_A_BILL';

function withCharge(agreement: Agreement, finding: ChargeFinding): Agreement {
  const { tripPriceCents, fuel, fees } = agreement;
  if (finding.type === 'TRIP_PRICE_WRONG') return { tripPriceCents: finding.billedCents, fuel, fees };
  const others = fees.filter((fee) => feeKey(fee.name) !== feeKey(finding.name));
  return { tripPriceCents, fuel, fees: [...others, { name: finding.name, amountCents: finding.billedCents }] };
}
