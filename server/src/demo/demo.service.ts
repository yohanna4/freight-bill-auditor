import { buildMessage, replySubject } from '../gmail/mime.js';
import type { GmailApi } from '../gmail/gmail.client.js';
import { headerOf, messageIdOf } from '../inbox/message.js';
import { isFinished } from '../issues/states.js';
import type { OutgoingRecord } from '../store/records.js';
import type { Store } from '../store/store.js';
import { demoFile, type DemoEmail, type DemoReply } from './demo-emails.js';

const bySentAt = (a: OutgoingRecord, b: OutgoingRecord) => (a.sentAt ?? '').localeCompare(b.sentAt ?? '');

/** The agent's newest email about a bill, as the trucking company received it. */
function latestOf(sent: OutgoingRecord[], issueId: string) {
  const latest = sent.filter((email) => email.issueId === issueId).sort(bySentAt).at(-1);
  return latest ? { subject: latest.subject, body: latest.body } : null;
}

export type TruckingGmail = Pick<GmailApi, 'send' | 'findReceived' | 'message'>;
export type DemoResult = 'SENT' | 'NOT_FOUND' | 'NOT_CONNECTED' | 'NOT_RECEIVED';

/**
 * Plays the trucking company in a demo. It sends real emails, but only the prepared
 * ones, only from the test trucking account and only to the agent's own address.
 * It has no way into the agent: the agent reads these emails like any others.
 */
export class DemoService {
  constructor(
    private readonly store: Store,
    private readonly gmail: TruckingGmail,
    private readonly agentEmail: string,
    private readonly emails: { bills: DemoEmail[]; replies: DemoReply[] },
  ) {}

  async choices() {
    const [connection, issues, sent] = await Promise.all([
      this.store.get('gmail', 'trucking'), this.store.list('issues'), this.store.list('outbox', { status: 'SENT' }),
    ]);
    // They can only answer an email they have received.
    const answered = issues.filter((issue) => !isFinished(issue.state) && sent.some((email) => email.issueId === issue.id));
    return {
      gmail: { status: connection?.status ?? 'NOT_CONNECTED', address: connection?.address ?? null },
      bills: this.emails.bills.map(({ id, title, subject, body, files }) => ({ id, title, subject, body, files })),
      replies: answered.sort((a, b) => b.number - a.number).map(({ id, title, loadNumber }) => ({
        issueId: id, title, received: latestOf(sent, id),
        choices: this.emails.replies.filter(({ load }) => load === null || load === loadNumber)
          .map((reply) => ({ id: reply.id, title: reply.title, subject: null, body: reply.body.replaceAll('{load}', loadNumber ?? ''), files: reply.files })),
      })),
    };
  }

  async sendBill(id: string): Promise<DemoResult> {
    const email = this.emails.bills.find((item) => item.id === id);
    if (!email) return 'NOT_FOUND';
    if (!(await this.store.get('gmail', 'trucking'))) return 'NOT_CONNECTED';
    await this.send(email.subject, email.body, email.files, null, null);
    return 'SENT';
  }

  /** Answers the agent's latest email about this bill, in the same conversation. */
  async sendReply(id: string, issueId: string): Promise<DemoResult> {
    const reply = this.emails.replies.find((item) => item.id === id);
    const issue = await this.store.get('issues', issueId);
    if (!reply || !issue?.loadNumber || (reply.load !== null && reply.load !== issue.loadNumber)) return 'NOT_FOUND';
    if (!(await this.store.get('gmail', 'trucking'))) return 'NOT_CONNECTED';
    const latest = (await this.store.list('outbox', { issueId, status: 'SENT' })).sort(bySentAt).at(-1);
    if (!latest?.sentAt) return 'NOT_FOUND';
    const found = await this.gmail.findReceived(latest.id, latest.sentAt);
    const received = found && (await this.gmail.message(found.id));
    if (!received) return 'NOT_RECEIVED';
    const subject = replySubject(headerOf(received, 'subject') || latest.subject, issue.loadNumber);
    await this.send(subject, reply.body.replaceAll('{load}', issue.loadNumber), reply.files, messageIdOf(received), received.threadId);
    return 'SENT';
  }

  private async send(subject: string, body: string, files: string[], inReplyTo: string | null, threadId: string | null) {
    await this.gmail.send(buildMessage({ key: null, to: this.agentEmail, subject, body, inReplyTo, files: files.map(demoFile) }), threadId);
  }
}
