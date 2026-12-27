import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../config/config.js';
import { auditBill } from '../audit/audit.js';
import { normaliseName } from '../audit/repeats.js';
import type { Agreement, AuditResult, Bill, Decision, DeliveryProof, Load, PreviousBill } from '../audit/types.js';
import { PricesService } from '../prices/prices.service.js';
import { billsIn, type BillInEmail } from './bill-reading/bills-in-email.js';
import type { BillRecord, CarrierRecord, EmailRecord, EventRecord, IssueRecord, LoadRecord } from '../store/records.js';
import { safeId, STORE, type Store } from '../store/store.js';
import { DEFAULT_SETTINGS } from '../settings/settings.service.js';
import { decideNext, type ReplyFacts } from './decide.js';
import type { PersonResult } from './person-result.js';
import { describe } from './describe.js';
import { eventId, eventOf, touch } from './history.js';
import { assertMove, canMove, isFinished, type IssueState } from './states.js';
import { choicesFor, needsPrice, type Choice } from './choices.js';
import { mentionsBankChange, readableDocuments, toBill, toProof, UNKNOWN_CARRIER } from './bill-reading/to-bill.js';

const FIRST_ISSUE = 101;

export interface AgreedPrice {
  pickupAt: string;
  agreement: Agreement;
}

const ANSWERS: Record<Exclude<Choice, 'AGREED' | 'NOT_AGREED'>, { what: string; path: IssueState[] }> = {
  PAY_AGREED: { what: 'Decided to pay only the agreed amount', path: ['CHECKING', 'OK_TO_PAY'] },
  PAY_BILLED: { what: 'Checked the bill and accepted it', path: ['CHECKING', 'OK_TO_PAY'] },
  WRITE_EMAIL: { what: 'Asked for an email to the trucking company', path: ['CHECKING', 'EMAIL_READY'] },
  MORE_TIME: { what: 'Asked for an email that requests more time', path: ['CHECKING', 'EMAIL_READY'] },
  WAS_SENT: { what: 'Found the email in Gmail, so it was sent', path: ['CHECKING', 'EMAIL_READY', 'WAITING_FOR_REPLY'] },
};
const STEP_TEXT: Partial<Record<IssueState, string>> = {
  OK_TO_PAY: 'OK to pay', EMAIL_READY: 'An email is needed', WAITING_FOR_REPLY: 'Waiting for their reply',
};

/** Turns what was read into issues, and moves each issue to its next state. */
@Injectable()
export class IssuesService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(PricesService) private readonly prices: PricesService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  /** Safe to run again after a crash: a bill that was already saved is skipped. */
  async handleRead(email: EmailRecord): Promise<void> {
    const { issueIds, hasBill, hasUnreadable, loadsWithProof } = await this.takeIn(email, null);
    if (!hasBill && hasUnreadable) return this.openWithoutBill(email, null, { action: 'ASK_PERSON', reason: 'UNREADABLE_DOCUMENT' });
    if (!hasBill && loadsWithProof.length === 0) return this.sendToReview(email);
    const proven = await this.useProofs(email, loadsWithProof, issueIds);
    await this.finish(email, [...email.issueIds, ...issueIds, ...proven]);
  }

  /**
   * The email is dealt with. A file that could not be read may be another bill, so
   * a person must see the email, unless one of its bills already asks them about it.
   */
  async finish(email: EmailRecord, ids: string[]): Promise<void> {
    const issueIds = [...new Set(ids)];
    const done: EmailRecord = { ...email, status: 'DONE', issueIds };
    if (email.attachments.some((item) => item.text === null)) {
      const issues = await Promise.all(issueIds.map((id) => this.store.get('issues', id)));
      const asked = issues.some((issue) => issue?.state === 'NEEDS_PERSON' && (issue.note === 'EVIDENCE' || issue.note === 'UNCLEAR_REPLY'
        || (issue.decision?.action === 'ASK_PERSON' && issue.decision.reason === 'UNREADABLE_DOCUMENT')));
      if (!asked) Object.assign(done, { status: 'REVIEW', reviewReason: 'UNREADABLE_FILE' });
    }
    await this.store.put('emails', email.id, done);
  }

  /** Checks the other open bills that a proof in this email belongs to. */
  async useProofs(email: EmailRecord, loadNumbers: string[], alreadyChecked: string[]): Promise<string[]> {
    const checked: string[] = [];
    for (const loadNumber of loadNumbers) {
      for (const issue of await this.store.list('issues', { loadNumber })) {
        if (alreadyChecked.includes(issue.id) || isFinished(issue.state) || !issue.findings.some((finding) => finding.type.startsWith('PROOF_'))) continue;
        await this.recheck(issue, 'Proof of delivery arrived', email.id);
        checked.push(issue.id);
      }
    }
    return checked;
  }

  /** Saves the proofs and bills in an email, and checks each bill. replyLoad is the load that a reply is about. */
  async takeIn(email: EmailRecord, replyLoad: string | null) {
    if (!email.reading) throw new Error('The email has not been read');
    const senders = await this.store.list('carriers', { email: email.from });
    const documents = readableDocuments(email);
    const bills = billsIn(email.reading.documents, documents);
    let hasUnreadable = email.attachments.some((item) => item.text === null);

    const loadsWithProof = new Set<string>();
    const proofs = email.reading.documents.flatMap((item) => (item.proof ? [toProof(item.proof, documents[item.document]?.text ?? '')] : []));
    const expected = bills.length === 1 ? bills[0]!.read.loadNumbers[0] : bills.length === 0 ? replyLoad : null;
    // A single proof sent with one bill or in a reply belongs to that load, so a wrong load number is noticed.
    // When one of several proofs is for that load, the others are for other loads.
    const mixed = proofs.length > 1 && proofs.some((proof) => proof && expected && normaliseName(proof.loadNumber) === normaliseName(expected));
    for (const proof of proofs) {
      const loadNumber = mixed ? proof?.loadNumber : expected ?? proof?.loadNumber;
      if (proof && loadNumber && (await this.saveProof(loadNumber, proof, email.id, senders))) loadsWithProof.add(loadNumber);
      else hasUnreadable = true;
    }
    const issueIds: string[] = [];
    for (const item of bills) {
      issueIds.push(await this.handleBill(email, item, senders, hasUnreadable));
    }
    return { issueIds, hasBill: bills.length > 0, hasUnreadable, loadsWithProof: [...loadsWithProof] };
  }

  /** Keeps an email that is not a bill where a person will see it. It never becomes a freight issue. */
  async sendToReview(email: EmailRecord): Promise<void> {
    const text = readableDocuments(email).map((item) => item.text).join('\n');
    const reviewReason = mentionsBankChange(text) ? 'BANK_DETAILS' : (await this.answersFinished(email)) ? 'AFTER_FINISHED' : 'NOT_A_BILL';
    await this.store.put('emails', email.id, { ...email, status: 'REVIEW', reviewReason });
  }

  /** True for a reply about bills that are all finished. One of them may already be paid. */
  private async answersFinished(email: EmailRecord): Promise<boolean> {
    const thread = await this.store.list('emails', { threadId: email.threadId });
    const ids = new Set(thread.flatMap((item) => (item.id === email.id ? [] : item.issueIds)));
    if (ids.size === 0) return false;
    const issues = await Promise.all([...ids].map((id) => this.store.get('issues', id)));
    return issues.every((issue) => issue !== null && isFinished(issue.state));
  }

  /** For an email with nothing the agent can read. The issue and the email are saved together. */
  async openWithoutBill(email: EmailRecord, senders: CarrierRecord[] | null, decision: Decision): Promise<void> {
    const known = senders ?? (await this.store.list('carriers', { email: email.from }));
    const carrierName = known.length === 1 && known[0] ? known[0].name : 'A trucking company';
    await this.store.transaction(async (transaction) => {
      const counter = await transaction.get('counters', 'issues');
      const number = counter?.next ?? FIRST_ISSUE;
      const draft = this.newIssue(number, carrierName, null, email.id);
      const { issue, events } = this.advance(draft, { decision, findings: [], expected: null, replacesBillId: null }, 'Email arrived', { isNew: true });
      transaction.put('counters', 'issues', { next: number + 1 });
      transaction.put('issues', issue.id, issue);
      for (const event of events) transaction.put('events', eventId(event), event);
      transaction.put('emails', email.id, { ...email, status: 'DONE', issueIds: [issue.id] });
    });
  }

  /**
   * Runs every check again with the latest prices, agreement and proof. Returns
   * false when someone changed the issue in the meantime.
   */
  async recheck(issue: IssueRecord, why: string, emailId?: string, reply?: Omit<ReplyFacts, 'thanked'>): Promise<boolean> {
    const bill = issue.billId ? await this.store.get('bills', issue.billId) : null;
    if (!bill) return true;
    const result = await this.audit(bill, issue.hasUnreadableDocument, issue.number);
    if (issue.state === 'CHECKING' && result.decision.action === 'WAIT_FOR_DIESEL_PRICE') return true;
    const total = result.expected?.totalCents ?? null;
    const thanked = reply !== undefined && (await this.store.list('outbox', { issueId: issue.id }))
      .some((email) => email.kind === 'CORRECTION' && email.status === 'SENT' && email.totalCents === total);
    return this.store.transaction(async (transaction) => {
      const current = await transaction.get('issues', issue.id);
      // Someone changed it in the meantime. The next check looks at it again.
      if (!current || current.version !== issue.version) return false;
      const next = this.advance(current, result, why, { isNew: false, sameBill: true, reply: reply ? { ...reply, thanked } : null });
      if (emailId && !next.issue.emailIds.includes(emailId)) next.issue.emailIds.push(emailId);
      transaction.put('issues', issue.id, next.issue);
      transaction.put('bills', bill.id, { ...bill, status: billStatus(next.issue.state) });
      for (const event of next.events) transaction.put('events', eventId(event), event);
      return true;
    });
  }

  /** Saves a person's decision about a held bill. The version shows which facts they were looking at. */
  async answer(issueId: string, version: number, choice: keyof typeof ANSWERS, person: string): Promise<PersonResult> {
    return this.store.transaction(async (transaction) => {
      const issue = await transaction.get('issues', issueId);
      if (!issue) return 'NOT_FOUND';
      const bill = issue.billId ? await transaction.get('bills', issue.billId) : null;
      const email = issue.outgoingId ? await transaction.get('outbox', issue.outgoingId) : null;
      if (issue.version !== version) return 'CHANGED';
      if (!choicesFor(issue).includes(choice)) return 'NOT_ALLOWED';

      const { what } = ANSWERS[choice];
      // Nobody has to reply to a request for more time, so the bill stays with the person.
      const stays = choice === 'WAS_SENT' && email?.kind === 'MORE_TIME';
      const path = stays ? [] : ANSWERS[choice].path;
      const events: EventRecord[] = [];
      // The person has now seen any evidence.
      let next: IssueRecord = { ...issue, positions: (issue.positions ?? []).map((item) => ({ ...item, evidence: false })) };
      for (const [index, to] of path.entries()) {
        assertMove(next.state, to);
        const from = next.state;
        next = this.touch({ ...next, state: to });
        events.push(eventOf(next, index === 0 ? what : STEP_TEXT[to] ?? what, from, person));
      }
      if (stays) {
        next = this.touch(next);
        events.push(eventOf(next, what, next.state, person));
      }
      next.note = choice === 'WRITE_EMAIL' || choice === 'MORE_TIME' ? choice : stays ? 'MORE_TIME' : null;
      if (next.state === 'WAITING_FOR_REPLY') next.waitingSince = email?.sendingAt ?? next.updatedAt;
      if (next.state === 'OK_TO_PAY') {
        const billedCents = issue.expected && bill ? bill.totalCents : null;
        const amountCents = choice === 'PAY_AGREED' ? (issue.expected?.totalCents ?? null) : billedCents;
        next.resolution = { choice: choice === 'PAY_AGREED' ? 'PAY_AGREED' : 'PAY_BILLED', amountCents, by: person, at: next.updatedAt };
        if (bill) transaction.put('bills', bill.id, { ...bill, status: 'OK_TO_PAY' });
      }
      if (email?.status === 'UNCLEAR') {
        const sent = choice === 'WAS_SENT';
        transaction.put('outbox', email.id, { ...email, status: sent ? 'SENT' : 'CANCELLED', sentAt: sent ? email.sendingAt : null, revision: email.revision + 1 });
      }
      transaction.put('issues', issue.id, next);
      for (const event of events) transaction.put('events', eventId(event), event);
      return 'SAVED';
    });
  }

  /**
   * A person enters what was agreed for a load that has no price. It is saved with their
   * name, and the bill is then checked against it like any other.
   */
  async setPrice(issueId: string, version: number, { pickupAt, agreement }: AgreedPrice, person: string): Promise<PersonResult> {
    const seen = await this.store.get('issues', issueId);
    if (!seen) return 'NOT_FOUND';
    const bill = seen.billId ? await this.store.get('bills', seen.billId) : null;
    if (seen.version !== version) return 'CHANGED';
    if (!needsPrice(seen, bill)) return 'NOT_ALLOWED';
    const picked = Date.parse(pickupAt);
    const { prices } = await this.prices.saved();
    // An older price is never fetched later, so the bill would wait for ever.
    if (picked > this.now().getTime() || (agreement.fuel && !prices.some(({ publishedAt }) => Date.parse(publishedAt) <= picked))) return 'NO_DIESEL_PRICE';

    const proof = await this.findProof(bill);
    const id = safeId(bill.loadNumber);
    const saved = await this.store.transaction<PersonResult>(async (transaction) => {
      const issue = await transaction.get('issues', issueId);
      const load = await transaction.get('loads', id);
      if (issue?.version !== version) return 'CHANGED';
      if (load && (load.carrierId !== bill.carrierId || load.agreements.length > 0)) return 'NOT_ALLOWED';
      const agreements = [{ ...agreement, savedAt: this.now().toISOString(), savedBy: person }];
      transaction.put('loads', id, load ? { ...load, agreements } : { loadNumber: bill.loadNumber, carrierId: bill.carrierId, pickupAt, agreements, proof, addedBy: person });
      assertMove(issue.state, 'CHECKING');
      const next = this.touch({ ...issue, state: 'CHECKING', note: null });
      const event = eventOf(next, 'Entered the agreed price', issue.state, person);
      transaction.put('issues', issue.id, next);
      transaction.put('events', eventId(event), event);
      return 'SAVED';
    });
    if (saved !== 'SAVED') return saved;
    // If this fails, the next check looks at every issue that is still being checked.
    await this.checkLoad(bill.loadNumber).catch(() => undefined);
    return 'SAVED';
  }

  /** Every bill that waited for this price, oldest first, so a second bill for the load is noticed. */
  private async checkLoad(loadNumber: string): Promise<void> {
    const issues = (await this.store.list('issues')).filter((issue) => issue.loadNumber && normaliseName(issue.loadNumber) === normaliseName(loadNumber));
    for (const issue of issues.sort((a, b) => a.number - b.number)) {
      const waited = issue.state === 'NEEDS_PERSON' && issue.decision?.action === 'ASK_SHIPPING_STAFF';
      if (waited || issue.state === 'CHECKING') await this.recheck(issue, 'Checked with the agreed price');
    }
  }

  /** The proof that came with a bill, or on its own, while its load was not known yet. */
  private async findProof(bill: BillRecord): Promise<LoadRecord['proof']> {
    const carrier = await this.store.get('carriers', bill.carrierId);
    const emails = carrier ? await this.store.list('emails', { from: carrier.email }) : [];
    const found: (DeliveryProof & { emailId: string })[] = [];
    for (const email of emails) {
      const documents = readableDocuments(email);
      const read = email.reading?.documents ?? [];
      const proofs = read.flatMap((item) => (item.proof ? [toProof(item.proof, documents[item.document]?.text ?? '')] : [])).filter((proof) => proof !== null);
      const only = email.id === bill.emailId && proofs.length === 1 && read.filter((item) => item.bill).length === 1;
      // A single proof sent with one bill belongs to it, so a wrong load number is noticed.
      for (const proof of proofs) if (only || normaliseName(proof.loadNumber) === normaliseName(bill.loadNumber)) found.push({ ...proof, emailId: email.id });
    }
    return found.find((proof) => normaliseName(proof.loadNumber) === normaliseName(bill.loadNumber)) ?? found[0] ?? null;
  }

  private async handleBill(
    email: EmailRecord,
    { id, read, documentText, part }: BillInEmail,
    senders: CarrierRecord[],
    hasUnreadable: boolean,
  ): Promise<string> {
    const billId = `${email.id}-${id}`;
    const saved = await this.store.get('bills', billId);
    if (saved) return saved.issueId;

    const { bill, carrierName } = toBill(billId, read, documentText, part, senders);
    const loadCount = new Set(read.loadNumbers.map(normaliseName).filter(Boolean)).size;
    const bankChange = mentionsBankChange(`${email.subject}\n${email.bodyText}\n${documentText}`);
    const holdFor = bankChange ? 'BANK_DETAILS' : loadCount === 0 ? 'NO_LOAD_NUMBER' : loadCount > 1 ? 'SEVERAL_LOADS' : null;
    const result: AuditResult = holdFor
      ? { decision: { action: 'ASK_PERSON', reason: holdFor }, findings: [], expected: null, replacesBillId: null }
      : await this.audit(bill, hasUnreadable, null);

    const { decision, replacesBillId } = result;
    const earlierId = decision.action === 'LINK_TO_EXISTING' ? decision.billId : replacesBillId;
    const earlier = earlierId ? await this.store.get('bills', earlierId) : null;
    if (earlierId && !earlier) throw new Error('EARLIER_BILL_MISSING');

    return this.store.transaction(async (transaction) => {
      const existing = earlier ? await transaction.get('issues', earlier.issueId) : null;
      const counter = await transaction.get('counters', 'issues');
      if (earlier && !existing) throw new Error('EARLIER_ISSUE_MISSING');

      if (decision.action === 'LINK_TO_EXISTING' && existing) {
        if (existing.emailIds.includes(email.id)) return existing.id;
        const issue = this.touch({ ...existing, emailIds: [...existing.emailIds, email.id] });
        transaction.put('issues', issue.id, issue);
        const event = eventOf(issue, 'The same bill arrived again. Nothing changed', issue.state);
        transaction.put('events', eventId(event), event);
        return issue.id;
      }

      const number = counter?.next ?? FIRST_ISSUE;
      const start: IssueRecord = existing
        ? { ...existing, billId, emailIds: [...new Set([...existing.emailIds, email.id])], hasUnreadableDocument: hasUnreadable }
        : { ...this.newIssue(number, carrierName, bill, email.id), hasUnreadableDocument: hasUnreadable };
      const { issue, events } = this.advance(start, result, existing ? 'A corrected bill arrived' : 'Bill arrived', { isNew: !existing });

      if (!existing) transaction.put('counters', 'issues', { next: number + 1 });
      if (earlier && existing) transaction.put('bills', earlier.id, { ...earlier, status: 'REPLACED' });
      const record: BillRecord = {
        ...bill,
        issueId: issue.id,
        version: earlier && existing ? earlier.version + 1 : 1,
        emailId: email.id,
        carrierName,
        status: billStatus(issue.state),
      };
      transaction.put('bills', billId, record);
      transaction.put('issues', issue.id, issue);
      for (const event of events) transaction.put('events', eventId(event), event);
      return issue.id;
    });
  }

  /** Collects the saved data and runs the audit. issueNumber is null for a bill that has no issue yet. */
  private async audit(bill: Bill, hasUnreadable: boolean, issueNumber: number | null): Promise<AuditResult> {
    const [load, bills, diesel, settings] = await Promise.all([
      bill.loadNumber.trim() ? this.store.get('loads', safeId(bill.loadNumber)) : null,
      bill.carrierId === UNKNOWN_CARRIER ? [] : this.store.list('bills', { carrierId: bill.carrierId }),
      this.prices.saved(),
      this.store.get('settings', 'current'),
    ]);
    // When an issue is checked again, only earlier issues count. A later duplicate must not affect the first bill.
    const previousBills: PreviousBill[] = bills.filter((other) => issueNumber === null || issueNumberOf(other.issueId) < issueNumber);
    const result = auditBill({ bill, load: load && toLoad(load), previousBills, diesel, settings: settings ?? DEFAULT_SETTINGS });

    // The document that could not be read may be the missing proof, so a person looks before anyone is asked for it.
    const proofIsOpen = result.findings.some((finding) => finding.type === 'PROOF_MISSING' || finding.type === 'PROOF_DOES_NOT_MATCH');
    return hasUnreadable && proofIsOpen ? { ...result, decision: { action: 'ASK_PERSON', reason: 'UNREADABLE_DOCUMENT' } } : result;
  }

  /** Only the trucking company that has the load can send its proof. */
  private async saveProof(
    loadNumber: string,
    proof: { loadNumber: string; deliveredOn: string },
    emailId: string,
    senders: CarrierRecord[],
  ): Promise<boolean> {
    return this.store.transaction(async (transaction) => {
      const load = await transaction.get('loads', safeId(loadNumber));
      if (!load) return true; // The bill for an unknown load already goes to a person.
      if (!senders.some((carrier) => carrier.id === load.carrierId)) return false;
      const alreadyMatches = load.proof && normaliseName(load.proof.loadNumber) === normaliseName(load.loadNumber);
      if (!alreadyMatches) transaction.put('loads', safeId(loadNumber), { ...load, proof: { ...proof, emailId } });
      return true;
    });
  }

  private newIssue(number: number, carrierName: string, bill: Bill | null, emailId: string): IssueRecord {
    const at = this.now().toISOString();
    return {
      id: `FB-${number}`, number, state: 'NEW', title: '', carrierName, loadNumber: bill?.loadNumber || null, billId: bill?.id ?? null,
      decision: null, findings: [], expected: null, hasUnreadableDocument: bill === null, emailIds: [emailId],
      note: null, outgoingId: null, positions: [], lastReplyId: null, waitingSince: null, resolution: null, version: 0, createdAt: at, updatedAt: at,
    };
  }

  private touch(issue: IssueRecord): IssueRecord {
    return touch(issue, this.now());
  }

  /** Follows the allowed arrows to the state the decision asks for, and records each move. */
  private advance(start: IssueRecord, result: AuditResult, why: string, { isNew, sameBill = false, reply = null }: { isNew: boolean; sameBill?: boolean; reply?: ReplyFacts | null }) {
    const { state: target, note } = decideNext({
      state: start.state, note: start.note, before: start.findings, result, positions: start.positions ?? [], sameBill, reply,
    });
    const events: EventRecord[] = [];
    let issue: IssueRecord = {
      ...start,
      title: describe(start.carrierName, result.decision, result.findings),
      decision: result.decision,
      findings: result.findings,
      expected: result.expected,
      note,
      ...(target === 'WAITING_FOR_REPLY' && { waitingSince: this.now().toISOString() }),
    };
    const move = (to: IssueState, what: string) => {
      assertMove(issue.state, to);
      const from = issue.state;
      issue = this.touch({ ...issue, state: to });
      events.push(eventOf(issue, what, from));
    };
    if (isNew) {
      issue = this.touch(issue);
      events.push(eventOf(issue, why, null));
    }
    // Without confirmed numbers there is nothing to check, so it goes straight to a person.
    const skipChecking = issue.state === 'NEW' && target === 'NEEDS_PERSON' && result.expected === null;
    if (!skipChecking && issue.state !== 'CHECKING') {
      if (issue.state === 'WAITING_FOR_REPLY') move('READING_REPLY', why);
      if (target !== 'WAITING_FOR_REPLY' && canMove(issue.state, 'CHECKING')) move('CHECKING', isNew ? 'Checking the bill' : why);
    }
    if (issue.state !== target) move(target, issue.title);
    if (events.length === 0) {
      issue = this.touch(issue);
      events.push(eventOf(issue, why, issue.state));
    }
    return { issue, events };
  }
}

const issueNumberOf = (issueId: string) => Number(issueId.slice('FB-'.length));

const billStatus = (state: IssueState): BillRecord['status'] =>
  state === 'OK_TO_PAY' ? 'OK_TO_PAY' : state === 'STOPPED' ? 'STOPPED' : 'OPEN';

function toLoad(record: LoadRecord): Load {
  return {
    loadNumber: record.loadNumber,
    carrierId: record.carrierId,
    pickupAt: record.pickupAt,
    agreement: record.agreements.at(-1) ?? null,
    proof: record.proof,
  };
}
