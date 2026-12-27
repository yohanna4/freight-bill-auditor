import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../config/config.js';
import { randomUUID } from 'node:crypto';
import { DisputesService } from '../disputes/disputes.service.js';
import { InboxService } from '../inbox/inbox.service.js';
import { IssuesService } from '../issues/issues.service.js';
import { readableDocuments, mayHoldBill } from '../issues/bill-reading/to-bill.js';
import { PricesService } from '../prices/prices.service.js';
import { READER, type Reader, type ReadResult } from '../reader/gemini-reader.js';
import { RepliesService } from '../replies/replies.service.js';
import type { Doing, EmailRecord, RunRecord } from '../store/records.js';
import { STORE, type Store } from '../store/store.js';

const LOCK_FOR = 10 * 60_000;
/** Small batches, so one check finishes well before its lock runs out. */
export const EMAILS_PER_RUN = 5;
const DRAFTS_PER_RUN = 5;
const SENDS_PER_RUN = 20;
const MAX_BAD_ANSWERS = 2;
const MAX_FAILURES = 4;
/** How often, and how many times, soon() tries while another check runs. */
const TRY_EVERY = 5000;
const MAX_TRIES = 36;

type Tell = (step: Doing['step'], email?: Pick<Doing, 'emailId' | 'position' | 'of'>) => Promise<void>;

export type RunResult = RunRecord | { alreadyRunning: true };

@Injectable()
export class JobsService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(PricesService) private readonly prices: PricesService,
    @Inject(READER) private readonly reader: Reader,
    @Inject(IssuesService) private readonly issues: IssuesService,
    @Inject(DisputesService) private readonly disputes: DisputesService,
    @Inject(RepliesService) private readonly replies: RepliesService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async run(trigger: RunRecord['trigger']): Promise<RunResult> {
    const id = randomUUID();
    if (!(await this.lock(id))) return { alreadyRunning: true };
    const run: RunRecord = {
      startedAt: this.now().toISOString(), finishedAt: null, doing: null, trigger,
      emailsSaved: 0, emailsRead: 0, issuesChecked: 0, moreToDo: false, errors: [],
    };
    const tell: Tell = (step, email = { emailId: null, position: null, of: null }) => {
      run.doing = { step, ...email };
      return this.store.put('runs', id, run);
    };
    try {
      // One part failing does not stop the others. A bill that needs the failed part waits.
      await this.step(run, async () => {
        await tell('GETTING_EMAIL');
        run.emailsSaved = await this.inbox.sync();
      });
      await this.step(run, async () => {
        await tell('GETTING_PRICES');
        await this.prices.refresh();
      });
      await this.step(run, () => this.readEmails(run, tell));
      await this.step(run, async () => {
        const unsettled = await this.store.list('issues', { state: 'CHECKING' });
        if (unsettled.length > 0) await tell('CHECKING_AGAIN');
        for (const issue of unsettled) {
          await this.issues.recheck(issue, 'Checked again');
          run.issuesChecked += 1;
        }
      });
      await this.step(run, () => this.disputes.tidy());
      await this.step(run, () => this.disputes.remind());
      await this.step(run, () => this.writeEmails(run, tell));
      await this.step(run, () => this.sendEmails(run, tell));
      run.doing = null;
      run.finishedAt = this.now().toISOString();
      await this.store.put('runs', id, run);
      return run;
    } finally {
      await this.unlock(id);
    }
  }

  /** Tests replace this, so they do not have to wait. */
  wait = () => new Promise<void>((done) => { setTimeout(done, TRY_EVERY); });
  private asked = false;
  private following: Promise<void> | null = null;

  /**
   * Starts a check that nobody waits for, after a person did something it can go on with. When one is
   * running already, another follows it. If this fails, the schedule still does the work.
   */
  soon(): Promise<void> {
    this.asked = true;
    this.following ??= this.follow().catch(() => undefined).finally(() => { this.following = null; });
    return this.following;
  }

  private async follow() {
    for (let tries = 0; this.asked && tries < MAX_TRIES; tries += 1) {
      this.asked = false;
      if ('alreadyRunning' in (await this.run('PERSON'))) {
        this.asked = true;
        await this.wait();
      }
    }
  }

  /** Does something while no check can run. null when one is running now. */
  async alone<T>(work: () => Promise<T>): Promise<T | null> {
    const id = randomUUID();
    if (!(await this.lock(id))) return null;
    try {
      return await work();
    } finally {
      await this.unlock(id);
    }
  }

  /** What the running check is doing, or null when none is running. Three small reads, so the app can ask often. */
  async progress() {
    const lock = await this.store.get('locks', 'check');
    if (!lock || Date.parse(lock.expiresAt) <= this.now().getTime()) return null;
    const run = await this.store.get('runs', lock.owner);
    if (!run?.doing || run.finishedAt) return null;
    const { emailId, ...doing } = run.doing;
    const email = emailId ? await this.store.get('emails', emailId) : null;
    return { ...doing, subject: email?.subject ?? null };
  }

  private async step(run: RunRecord, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      run.errors.push(errorCode(error));
    }
  }

  private async writeEmails(run: RunRecord, tell: Tell) {
    const waiting = await this.disputes.toWrite();
    if (waiting.length > DRAFTS_PER_RUN) run.moreToDo = true;
    if (waiting.length > 0) await tell('WRITING');
    for (const issueId of waiting.slice(0, DRAFTS_PER_RUN)) await this.step(run, () => this.disputes.write(issueId));
  }

  private async sendEmails(run: RunRecord, tell: Tell) {
    const waiting = await this.disputes.toSend();
    if (waiting.length > 0) await tell('SENDING');
    for (const email of waiting.slice(0, SENDS_PER_RUN)) await this.step(run, () => this.disputes.send(email.id));
  }

  private async readEmails(run: RunRecord, tell: Tell) {
    const waiting = (await this.store.list('emails', { status: 'TO_READ' })).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    run.moreToDo = waiting.length > EMAILS_PER_RUN;
    const batch = waiting.slice(0, EMAILS_PER_RUN);
    for (const [index, email] of batch.entries()) {
      const result = await this.readEmail(email, (step) => tell(step, { emailId: email.id, position: index + 1, of: batch.length }));
      if (result === 'READ') run.emailsRead += 1;
      else {
        // Later emails wait too, so bills are always handled in the order they arrived.
        run.moreToDo = true;
        run.errors.push(`GEMINI_${result.reason}`);
        return;
      }
    }
  }

  private async readEmail(email: EmailRecord, tell: Tell): Promise<'READ' | Extract<ReadResult, { kind: 'UNAVAILABLE' }>> {
    if (!email.reading && !email.replyTo?.length) {
      const issues = await this.replies.match(email);
      if (issues.length > 0) {
        email = { ...email, replyTo: issues.map(({ id }) => id) };
        await this.store.put('emails', email.id, email);
      }
    }
    if (email.replyTo?.length) return this.readReply(email, tell);
    if (!email.reading) {
      const documents = readableDocuments(email);
      const onlyUnreadable = documents.length === 1 && email.attachments.length > 0 && !mayHoldBill(email.bodyText);
      if (onlyUnreadable) {
        // A scan has nothing for Gemini to read, so no request is used.
        await this.issues.openWithoutBill(email, null, { action: 'ASK_PERSON', reason: 'NO_TEXT_IN_DOCUMENT' });
        return 'READ';
      }
      if (email.attachments.length === 0 && !mayHoldBill(email.bodyText)) {
        // Text with no amount cannot be a bill, so no request is used here either.
        await this.issues.sendToReview(email);
        return 'READ';
      }
      await tell('READING');
      const result = await this.reader.read(documents);
      if (result.kind === 'UNAVAILABLE') return result;
      if (result.kind === 'BAD_ANSWER') {
        const failedReads = email.failedReads + 1;
        if (failedReads < MAX_BAD_ANSWERS) return this.readEmailAgain({ ...email, failedReads }, tell);
        await this.issues.openWithoutBill({ ...email, failedReads }, null, { action: 'ASK_PERSON', reason: 'READING_FAILED' });
        return 'READ';
      }
      email = { ...email, reading: result.reading };
      await this.store.put('emails', email.id, email);
    }
    await tell('COMPARING');
    try {
      await this.issues.handleRead(email);
    } catch (error) {
      // One bad email must not block the ones behind it for ever.
      const failedReads = email.failedReads + 1;
      if (failedReads < MAX_FAILURES) {
        await this.store.put('emails', email.id, { ...email, failedReads });
        throw error;
      }
      await this.issues.openWithoutBill({ ...email, failedReads }, null, { action: 'ASK_PERSON', reason: 'READING_FAILED' });
    }
    return 'READ';
  }

  /** One request reads the attached documents and sorts the reply. */
  private async readReply(email: EmailRecord, tell: Tell): Promise<'READ' | Extract<ReadResult, { kind: 'UNAVAILABLE' }>> {
    if (!email.reading) {
      if (this.replies.asksForBankChange(email)) {
        await this.replies.hold(email, 'BANK_DETAILS');
        return 'READ';
      }
      await tell('READING');
      const result = await this.reader.read(readableDocuments(email), await this.replies.points(email.replyTo));
      if (result.kind === 'UNAVAILABLE') return result;
      if (result.kind === 'BAD_ANSWER') {
        const failedReads = email.failedReads + 1;
        if (failedReads < MAX_BAD_ANSWERS) return this.readEmailAgain({ ...email, failedReads }, tell);
        await this.replies.hold({ ...email, failedReads }, 'UNCLEAR_REPLY');
        return 'READ';
      }
      email = { ...email, reading: result.reading };
      await this.store.put('emails', email.id, email);
    }
    await tell('COMPARING');
    try {
      await this.replies.handle(email);
    } catch (error) {
      const failedReads = email.failedReads + 1;
      if (failedReads < MAX_FAILURES) {
        await this.store.put('emails', email.id, { ...email, failedReads });
        throw error;
      }
      await this.replies.hold({ ...email, failedReads }, 'UNCLEAR_REPLY');
    }
    return 'READ';
  }

  private async readEmailAgain(email: EmailRecord, tell: Tell) {
    await this.store.put('emails', email.id, email);
    return this.readEmail(email, tell);
  }

  private lock(owner: string): Promise<boolean> {
    return this.store.transaction(async (transaction) => {
      const current = await transaction.get('locks', 'check');
      if (current && Date.parse(current.expiresAt) > this.now().getTime()) return false;
      transaction.put('locks', 'check', { owner, expiresAt: new Date(this.now().getTime() + LOCK_FOR).toISOString() });
      return true;
    });
  }

  /** Only removes its own lock. After a very slow check, the lock may belong to the next one. */
  private unlock(owner: string): Promise<void> {
    return this.store.transaction(async (transaction) => {
      const current = await transaction.get('locks', 'check');
      if (current?.owner === owner) transaction.remove('locks', 'check');
    });
  }
}

/** Short codes are safe to save. Any other message could hold email text or an address, so it is replaced. */
export function errorCode(error: unknown): string {
  if (error instanceof Error && /^[A-Z0-9_]{3,40}$/.test(error.message)) return error.message;
  return error instanceof Error && error.name === 'TimeoutError' ? 'TIMEOUT' : 'UNEXPECTED_ERROR';
}
