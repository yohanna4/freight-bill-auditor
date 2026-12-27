import { BadGatewayException, Inject, Injectable, NotFoundException, UnsupportedMediaTypeException } from '@nestjs/common';
import { DisputesService } from '../disputes/disputes.service.js';
import { GMAIL, type Gmail } from '../gmail/gmail.client.js';
import { emailSummary } from '../inbox/email-summary.js';
import { openAttachment } from '../inbox/message.js';
import type { Choice } from '../issues/choices.js';
import { IssuesService, type AgreedPrice } from '../issues/issues.service.js';
import { mustBeSaved } from '../issues/person-result.js';
import type { IssueState } from '../issues/states.js';
import { JobsService } from '../jobs/jobs.service.js';
import { PricesService } from '../prices/prices.service.js';
import { fileKinds } from '../replies/reading.js';
import { RepliesService } from '../replies/replies.service.js';
import type { EmailRecord } from '../store/records.js';
import { STORE, type Store } from '../store/store.js';
import { detail, summarise } from './view.js';

const withKinds = (email: EmailRecord) => {
  const [summary, kinds] = [emailSummary(email), fileKinds(email)];
  return { ...summary, attachments: summary.attachments.map((file, index) => ({ ...file, kind: kinds[index] ?? null })) };
};

@Injectable()
export class BillsService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(IssuesService) private readonly issues: IssuesService,
    @Inject(DisputesService) private readonly disputes: DisputesService,
    @Inject(RepliesService) private readonly replies: RepliesService,
    @Inject(PricesService) private readonly prices: PricesService,
    @Inject(GMAIL) private readonly gmail: Gmail,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  async list(state?: IssueState) {
    const [issues, bills, emails] = await Promise.all([
      this.store.list('issues', state ? { state } : {}), this.store.list('bills'), this.store.list('outbox'),
    ]);
    const billsOf = Map.groupBy(bills, (bill) => bill.issueId);
    const emailsOf = Map.groupBy(emails, (email) => email.issueId);
    const items = issues.sort((a, b) => b.number - a.number).map((issue) => summarise(issue, billsOf.get(issue.id) ?? [], emailsOf.get(issue.id) ?? [], new Date()));
    return { items, savedCents: items.reduce((sum, item) => sum + item.savedCents, 0) };
  }

  async one(id: string) {
    const issue = await this.store.get('issues', id);
    if (!issue) throw new NotFoundException();
    const [latest, bills, events, outbox, emails] = await Promise.all([
      this.prices.latest(),
      this.store.list('bills', { issueId: id }),
      this.store.list('events', { issueId: id }),
      this.store.list('outbox', { issueId: id }),
      Promise.all(issue.emailIds.map((emailId) => this.store.get('emails', emailId))),
    ]);
    const received = emails.filter((email) => email !== null);
    return {
      ...detail(issue, bills, outbox, received, new Date()),
      /** The newest diesel price, and the one this bill must use, which is the price at pickup. */
      fuel: { latest, used: issue.expected?.fuelCalculation ?? null, included: issue.expected !== null && issue.expected.fuelCalculation === null },
      history: events.sort((a, b) => a.issueVersion - b.issueVersion).map(({ at, by, what }) => ({ at, by, what })),
      emails: [
        ...received.map((email) => ({ ...withKinds(email), bodyText: email.bodyText, direction: 'IN', at: email.receivedAt })),
        ...outbox.flatMap(({ id: key, to, subject, body, sentAt }) =>
          (sentAt ? [{ id: key, from: `To ${to}`, subject, bodyText: body, direction: 'OUT', at: sentAt, attachments: [] }] : [])),
      ].sort((a, b) => a.at.localeCompare(b.at)),
    };
  }

  /** An original file from an email of this bill. Only its text is saved here, so the file itself comes from Gmail. */
  async file(id: string, emailId: string, index: number) {
    const issue = await this.store.get('issues', id);
    if (!issue?.emailIds.includes(emailId)) throw new NotFoundException();
    const file = await this.gmail.message(emailId).then((message) => message && openAttachment(this.gmail, message, index))
      .catch(() => { throw new BadGatewayException('Gmail did not answer'); });
    if (!file) throw new NotFoundException();
    if (!file.type) throw new UnsupportedMediaTypeException();
    return { type: file.type, bytes: file.bytes };
  }

  async answer(id: string, version: number, choice: Choice, person: string) {
    mustBeSaved(choice === 'AGREED' || choice === 'NOT_AGREED'
      ? await this.replies.answer(id, version, choice === 'AGREED', person)
      : await this.issues.answer(id, version, choice, person));
    return this.goOn(id);
  }

  async setPrice(id: string, version: number, price: AgreedPrice, person: string) {
    mustBeSaved(await this.issues.setPrice(id, version, price, person));
    const after = await this.goOn(id);
    // Other bills may have waited for the same price. A check writes their emails, so this person does not wait for them.
    if ((await this.disputes.toWrite()).length > 0) void this.jobs.soon();
    return after;
  }

  /**
   * The next email is written now, and sent when it needs no approval, so the person does not have to
   * wait for the next check. If something fails, that check does it.
   */
  private async goOn(id: string) {
    const after = await this.store.get('issues', id);
    if (after?.state === 'EMAIL_READY') await this.disputes.write(id).then(() => this.sendReady(id)).catch(() => undefined);
    return this.one(id);
  }

  /** Sends only an email that is approved or allowed to go out by itself, and nothing while paused. */
  private async sendReady(id: string) {
    const issue = await this.store.get('issues', id);
    if (issue?.outgoingId) await this.disputes.send(issue.outgoingId);
  }

  async approve(id: string, version: number, text: string | null, person: string) {
    mustBeSaved(await this.disputes.approve(id, version, text, person));
    // Sent now if possible. If anything goes wrong, the approval is saved and the next check continues safely.
    await this.sendReady(id).catch(() => undefined);
    return this.one(id);
  }

  async reject(id: string, version: number, person: string) {
    mustBeSaved(await this.disputes.reject(id, version, person));
    return this.one(id);
  }
}
