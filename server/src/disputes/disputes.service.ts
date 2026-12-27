import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, CONFIG, type Clock } from '../config/config.js';
import { GMAIL, type Gmail } from '../gmail/gmail.client.js';
import { isIncoming, messageIdOf } from '../inbox/message.js';
import type { PersonResult } from '../issues/person-result.js';
import { change } from '../issues/history.js';
import { DEFAULT_SETTINGS, type Settings } from '../settings/settings.service.js';
import type { IssueRecord, Note, OutgoingKind, OutgoingRecord } from '../store/records.js';
import { STORE, type Store } from '../store/store.js';
import { fill, isAllowed, kindOf, planEmail, standardTemplate } from './email-text.js';
import { isCurrent, isOpen } from './outgoing.js';
import { reminderStep } from './reminders.js';
import { buildMessage, isAddress, replySubject } from '../gmail/mime.js';
import { WRITER, type Writer } from './gemini-writer.js';

/** After this many emails without agreement, a person takes over. */
export const MAX_ROUNDS = 2;
export const MAX_EMAIL_LENGTH = 5000;
/** An email that is still being sent is left alone for this long, because Gmail may only be slow. */
const SENDING_FOR = 2 * 60_000;

export interface DisputeOptions {
  companyName: string;
  /** Nothing is ever sent to an address outside this list. */
  sendOnlyTo: string[];
}

/** Small and routine emails may go out by themselves, once the owner allows it. Never after a person stepped in. */
export function maySendWithoutAsking(kind: OutgoingKind, issue: IssueRecord, settings: Settings): boolean {
  if (!settings.automaticSending || issue.note) return false;
  if (kind === 'PROOF' || kind === 'REMINDER') return true;
  return issue.decision?.action === 'DISPUTE' && issue.decision.overchargeCents <= settings.limitCents;
}

/** Writes emails, waits for approval, and sends each one once. Follows section 6.6 of the design. */
@Injectable()
export class DisputesService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(GMAIL) private readonly gmail: Gmail,
    @Inject(WRITER) private readonly writer: Writer,
    @Inject(CONFIG) private readonly options: DisputeOptions,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  /** Issue IDs that need an email written. */
  async toWrite(): Promise<string[]> {
    const [issues, emails] = await Promise.all([this.store.list('issues', { state: 'EMAIL_READY' }), this.store.list('outbox')]);
    const byIssue = Map.groupBy(emails, (email) => email.issueId);
    return issues
      .filter((issue) => !(byIssue.get(issue.id) ?? []).some((email) => email.status === 'SENDING' || (isOpen(email) && email.issueVersion === issue.version)))
      .sort((a, b) => a.number - b.number)
      .map((issue) => issue.id);
  }

  /** Writes the email for an issue. Uses at most one Gemini request. Safe to run again. */
  async write(issueId: string): Promise<void> {
    const issue = await this.store.get('issues', issueId);
    if (issue?.state !== 'EMAIL_READY' || !issue.billId) return;
    const emails = await this.store.list('outbox', { issueId });
    if (emails.some((email) => email.status === 'SENDING' || (isOpen(email) && email.issueVersion === issue.version))) return;

    const kind = kindOf(issue);
    const sent = emails.filter((email) => email.status === 'SENT');
    const rounds = sent.filter((email) => email.kind === 'DISPUTE' || email.kind === 'PROOF').length;
    const isRound = kind === 'DISPUTE' || kind === 'PROOF';
    if (isRound && rounds >= MAX_ROUNDS && issue.note !== 'WRITE_EMAIL') return this.hold(issue, 'TWO_ROUNDS', 'Two emails did not settle it, so a person takes over');
    await this.prepare(issue, kind, sent.length + 1, rounds > 0);
  }

  /** Sends a reminder after 2 and 4 working days, and hands the issue to a person after 6. */
  async remind(): Promise<void> {
    for (const issue of await this.store.list('issues', { state: 'WAITING_FOR_REPLY' })) {
      const emails = await this.store.list('outbox', { issueId: issue.id });
      const step = reminderStep(issue, emails, this.now());
      if (step.kind === 'HAND_OVER') await this.hold(issue, 'NO_REPLY', 'No reply after 6 working days, so a person takes over');
      // One that is written, on its way or unclear is dealt with first.
      const busy = emails.some((email) => email.status === 'SENDING' || email.status === 'UNCLEAR' || isCurrent(email, issue));
      if (step.kind === 'REMIND' && !busy) await this.prepare(issue, 'REMINDER', emails.filter((email) => email.status === 'SENT').length + 1, true);
    }
  }

  private async prepare(issue: IssueRecord, kind: OutgoingKind, round: number, again: boolean): Promise<void> {
    const bill = issue.billId ? await this.store.get('bills', issue.billId) : null;
    if (!bill) throw new Error('BILL_MISSING');
    const carrier = await this.store.get('carriers', bill.carrierId);
    const to = carrier?.email ?? '';
    if (!this.mayWriteTo(to)) return this.hold(issue, 'NO_ADDRESS', 'There is no address the agent may write to');

    // It answers their latest email, so the trucking company sees one conversation.
    const latestId = issue.emailIds.at(-1) ?? bill.emailId;
    const latest = await this.store.get('emails', latestId);
    const message = await this.gmail.message(latestId);
    const plan = planEmail(issue, bill, this.options.companyName, kind, again);
    // Reminders and requests for time are always the same, so they use no Gemini request.
    const written = kind === 'REMINDER' || kind === 'MORE_TIME' ? null : await this.writer.write(plan);
    const template = written && isAllowed(written, plan) ? written : standardTemplate(plan);

    const id = `${issue.id}_r${round}_${kind}`;
    const oldDraft = await this.store.transaction(async (transaction) => {
      const current = await transaction.get('issues', issue.id);
      const before = await transaction.get('outbox', id);
      const settings = { ...DEFAULT_SETTINGS, ...(await transaction.get('settings', 'current')) };
      if (current?.version !== issue.version) return null;
      if (before && !isOpen(before) && before.status !== 'CANCELLED') return null;
      const automatic = maySendWithoutAsking(kind, current, settings);
      const name = kind === 'REMINDER' ? 'a reminder' : 'the email';
      const what = automatic ? `Wrote ${name}. It can go out without asking` : `Wrote ${name} and asked for approval`;
      const next = change(transaction, current, this.now(), what, { outgoingId: id });
      transaction.put('outbox', id, {
        id, issueId: issue.id, issueVersion: next.version, round, kind, to, subject: replySubject(latest?.subject ?? '', bill.loadNumber),
        body: fill(template, plan), writtenBy: template === written ? 'GEMINI' : 'STANDARD_TEXT', edited: false, totalCents: plan.totalCents,
        status: automatic ? 'READY' : 'DRAFT', automatic, approvedBy: null, revision: (before?.revision ?? 0) + 1,
        threadId: message?.threadId ?? null, inReplyTo: message ? messageIdOf(message) : null, answersMessageAt: latest?.receivedAt ?? null,
        gmailDraftId: null, gmailMessageId: null, sendingAt: null, sentAt: null, createdAt: this.now().toISOString(),
      });
      return before?.gmailDraftId ?? null;
    });
    await this.removeDraft(oldDraft);
  }

  /** Approves exactly the version the person was looking at, with their own changes if they made any. */
  approve(issueId: string, version: number, text: string | null, person: string): Promise<PersonResult> {
    return this.store.transaction(async (transaction) => {
      const issue = await transaction.get('issues', issueId);
      if (!issue) return 'NOT_FOUND';
      const email = issue.outgoingId ? await transaction.get('outbox', issue.outgoingId) : null;
      if (issue.version !== version) return 'CHANGED';
      if (email?.status !== 'DRAFT' || !isCurrent(email, issue)) return 'NOT_ALLOWED';
      const body = text?.replaceAll('\r\n', '\n').trim() ?? email.body;
      const edited = body !== email.body;
      const next = change(transaction, issue, this.now(), edited ? 'Edited and approved the email' : 'Approved the email', { by: person });
      transaction.put('outbox', email.id, {
        ...email, body, edited: email.edited || edited, status: 'READY', automatic: false, approvedBy: person, issueVersion: next.version,
        // A draft already in Gmail may hold the old text.
        gmailDraftId: edited ? null : email.gmailDraftId, revision: email.revision + 1,
      });
      return 'SAVED';
    });
  }

  /** The bill stays on hold until the person chooses what to do. */
  async reject(issueId: string, version: number, person: string): Promise<PersonResult> {
    let draft: string | null = null;
    const result = await this.store.transaction<PersonResult>(async (transaction) => {
      const issue = await transaction.get('issues', issueId);
      if (!issue) return 'NOT_FOUND';
      const email = issue.outgoingId ? await transaction.get('outbox', issue.outgoingId) : null;
      if (issue.version !== version) return 'CHANGED';
      if (!email || !isCurrent(email, issue)) return 'NOT_ALLOWED';
      change(transaction, issue, this.now(), 'Rejected the email', { by: person, state: 'NEEDS_PERSON', note: 'REJECTED' });
      transaction.put('outbox', email.id, { ...email, status: 'CANCELLED', gmailDraftId: null, revision: email.revision + 1 });
      draft = email.gmailDraftId;
      return 'SAVED';
    });
    await this.removeDraft(draft);
    return result;
  }

  /** Emails that a check should look at: approved ones, and ones where sending was cut short. */
  async toSend(): Promise<OutgoingRecord[]> {
    const [ready, sending] = await Promise.all([this.store.list('outbox', { status: 'READY' }), this.store.list('outbox', { status: 'SENDING' })]);
    return [...sending, ...ready].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Takes one email as far as it can safely go. Two callers at once still send it only once. */
  async send(id: string): Promise<void> {
    let email = await this.store.get('outbox', id);
    if (email?.status === 'SENDING') email = await this.recover(email);
    if (email?.status !== 'READY') return;
    if (!this.mayWriteTo(email.to)) throw new Error('ADDRESS_NOT_ALLOWED');
    const settings = await this.store.get('settings', 'current');
    if (settings?.paused) return;

    const { revision } = email;
    let draftId = email.gmailDraftId;
    if (!draftId) {
      const created = await this.gmail.createDraft(buildMessage({ ...email, key: email.id }), email.threadId);
      const kept = await this.store.transaction(async (transaction) => {
        const current = await transaction.get('outbox', id);
        if (current?.status !== 'READY' || current.revision !== revision || current.gmailDraftId) return false;
        transaction.put('outbox', id, { ...current, gmailDraftId: created });
        return true;
      });
      // Someone else changed or prepared this email in the meantime.
      if (!kept) return this.removeDraft(created);
      draftId = created;
    }

    const newReply = await this.hasNewReply(email);
    const claimed = await this.store.transaction(async (transaction) => {
      const current = await transaction.get('outbox', id);
      const issue = await transaction.get('issues', email.issueId);
      const latest = { ...DEFAULT_SETTINGS, ...(await transaction.get('settings', 'current')) };
      if (current?.status !== 'READY' || current.revision !== revision || current.gmailDraftId !== draftId) return false;
      if (!issue || !isCurrent(current, issue) || latest.paused) return false;
      const notAllowedNow = current.automatic && !maySendWithoutAsking(current.kind, issue, latest);
      if (newReply || notAllowedNow) {
        const next = change(transaction, issue, this.now(), newReply ? 'A new email arrived first, so nothing was sent. Please look again' : 'The settings changed, so this email needs approval');
        transaction.put('outbox', id, { ...current, status: 'DRAFT', automatic: false, approvedBy: null, issueVersion: next.version, revision: revision + 1 });
        return false;
      }
      // Only one caller can make this change, so only one can send.
      transaction.put('outbox', id, { ...current, status: 'SENDING', sendingAt: this.now().toISOString() });
      return true;
    });
    if (!claimed) return;
    const sent = await this.gmail.sendDraft(draftId);
    await this.markSent(id, sent);
  }

  /** Cancels emails that are out of date and no longer needed, for example because a corrected bill arrived. */
  async tidy(): Promise<void> {
    const open = (await Promise.all([this.store.list('outbox', { status: 'DRAFT' }), this.store.list('outbox', { status: 'READY' })])).flat();
    for (const { id, issueId } of open) {
      const draft = await this.store.transaction(async (transaction) => {
        const email = await transaction.get('outbox', id);
        const issue = await transaction.get('issues', issueId);
        if (!email || !isOpen(email) || (issue && isCurrent(email, issue))) return null;
        transaction.put('outbox', id, { ...email, status: 'CANCELLED', gmailDraftId: null, revision: email.revision + 1 });
        return email.gmailDraftId;
      });
      await this.removeDraft(draft);
    }
  }

  /**
   * Sending was cut short. Gmail deletes a draft when it is sent, so a draft that
   * still exists did not go out. Without a draft or a sent email, nobody can be sure.
   */
  private async recover(email: OutgoingRecord): Promise<OutgoingRecord | null> {
    if (!email.sendingAt || !email.gmailDraftId) throw new Error('SENDING_RECORD_BROKEN');
    if (this.now().getTime() - Date.parse(email.sendingAt) < SENDING_FOR) return null;
    if (await this.gmail.draftExists(email.gmailDraftId)) {
      return this.store.transaction(async (transaction) => {
        const current = await transaction.get('outbox', email.id);
        const issue = await transaction.get('issues', email.issueId);
        if (current?.status !== 'SENDING' || current.sendingAt !== email.sendingAt || !issue) return null;
        // If the bill changed in the meantime, the versions differ and this email is cancelled later.
        const next: OutgoingRecord = { ...current, status: 'READY', sendingAt: null };
        transaction.put('outbox', email.id, next);
        return next;
      });
    }
    const sent = await this.gmail.findSent(email.id, email.sendingAt);
    if (sent) await this.markSent(email.id, sent);
    else {
      await this.store.transaction(async (transaction) => {
        const current = await transaction.get('outbox', email.id);
        const issue = await transaction.get('issues', email.issueId);
        if (current?.status !== 'SENDING' || !issue) return;
        if (issue.state === 'EMAIL_READY' || (current.kind === 'REMINDER' && issue.state === 'WAITING_FOR_REPLY')) {
          change(transaction, issue, this.now(), 'Sending was interrupted, and it is not clear if the email went out', { state: 'NEEDS_PERSON', note: 'SEND_UNCLEAR' });
        }
        transaction.put('outbox', email.id, { ...current, status: 'UNCLEAR' });
      });
    }
    return null;
  }

  private async markSent(id: string, sent: { id: string; threadId: string }): Promise<void> {
    await this.store.transaction(async (transaction) => {
      const email = await transaction.get('outbox', id);
      if (email?.status !== 'SENDING') return;
      const issue = await transaction.get('issues', email.issueId);
      // A corrected bill may have arrived during the sending. The issue then keeps its newer state.
      if (issue && issue.version === email.issueVersion) {
        const at = this.now();
        // Nobody has to reply to a request for more time, so the bill goes back to the person.
        if (email.kind === 'MORE_TIME') change(transaction, issue, at, 'Asked them for more time', { state: 'NEEDS_PERSON' });
        else if (email.kind === 'REMINDER') change(transaction, issue, at, 'Sent a reminder');
        else change(transaction, issue, at, 'Sent the email', { state: 'WAITING_FOR_REPLY', note: null, waitingSince: at.toISOString() });
      }
      transaction.put('outbox', id, { ...email, status: 'SENT', gmailMessageId: sent.id, threadId: sent.threadId, sentAt: this.now().toISOString() });
    });
  }

  /** An email in the same conversation that the agent has not read yet. */
  private async hasNewReply(email: OutgoingRecord): Promise<boolean> {
    if (!email.threadId) return false;
    for (const message of await this.gmail.thread(email.threadId)) {
      if (!isIncoming(message) || (email.answersMessageAt && Number(message.internalDate) <= Date.parse(email.answersMessageAt))) continue;
      const saved = await this.store.get('emails', message.id);
      if (!saved || saved.status === 'TO_READ') return true;
    }
    return false;
  }

  private mayWriteTo(address: string) {
    return isAddress(address) && this.options.sendOnlyTo.includes(address.toLowerCase());
  }

  private async hold(seen: IssueRecord, note: Note, what: string): Promise<void> {
    await this.store.transaction(async (transaction) => {
      const issue = await transaction.get('issues', seen.id);
      if (issue?.version === seen.version) change(transaction, issue, this.now(), what, { state: 'NEEDS_PERSON', note });
    });
  }

  /** A leftover draft is untidy but harmless, because only a saved draft ID can be sent. */
  private async removeDraft(draftId: string | null): Promise<void> {
    if (draftId) await this.gmail.deleteDraft(draftId).catch(() => undefined);
  }
}
