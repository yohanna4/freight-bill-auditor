import { Inject, Injectable } from '@nestjs/common';
import type { EmailRecord } from '../store/records.js';
import { STORE, type Store } from '../store/store.js';
import { GMAIL, ReconnectGmail, type Gmail } from '../gmail/gmail.client.js';
import { bodyText, hasAttachment, isAutomatic, isIncoming, readAttachments, senderAddress, senderVerified, subjectOf } from './message.js';

/** Saves new emails. Reading and deciding happen later, from the saved copy. */
@Injectable()
export class InboxService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(GMAIL) private readonly gmail: Gmail,
  ) {}

  async sync(): Promise<number> {
    const state = await this.store.get('gmail', 'connection');
    if (!state) throw new Error('GMAIL_NOT_CONNECTED');
    if (state.status === 'RECONNECT') throw new ReconnectGmail();
    try {
      let found = state.historyId ? await this.gmail.since(state.historyId) : null;
      if (!found) {
        // First check, or the position is too old. It is read before the list, so nothing falls in between.
        const { historyId } = await this.gmail.profile();
        found = { ids: await this.gmail.recent(), historyId };
      }
      let saved = 0;
      for (const id of found.ids) if (await this.save(id)) saved += 1;
      // Only now is every email stored, so the position can move.
      const latest = await this.store.get('gmail', 'connection');
      if (latest) await this.store.put('gmail', 'connection', { ...latest, historyId: found.historyId });
      return saved;
    } catch (error) {
      if (error instanceof ReconnectGmail) {
        const latest = await this.store.get('gmail', 'connection');
        if (latest) await this.store.put('gmail', 'connection', { ...latest, status: 'RECONNECT' });
      }
      throw error;
    }
  }

  private async save(id: string): Promise<boolean> {
    if (await this.store.get('emails', id)) return false;
    const message = await this.gmail.message(id);
    if (!message || !isIncoming(message)) return false;

    const from = senderAddress(message);
    const known = from !== '' && (await this.store.list('carriers', { email: from })).length > 0;
    const trusted = known && senderVerified(message);
    const base: EmailRecord = {
      id, threadId: message.threadId, from, subject: subjectOf(message),
      receivedAt: new Date(Number(message.internalDate)).toISOString(),
      bodyText: '', attachments: [], status: 'IGNORED', reviewReason: null, seenBy: null, failedReads: 0, reading: null, replyTo: [], issueIds: [],
    };
    // An attachment is still looked at, because billing software also sends automatically.
    if (trusted && isAutomatic(message) && !hasAttachment(message)) return this.store.create('emails', id, base);
    if (trusted) {
      return this.store.create('emails', id, {
        ...base, status: 'TO_READ', bodyText: bodyText(message), attachments: await readAttachments(this.gmail, message),
      });
    }
    // A stranger's document could be a bill, so a person sees that it arrived. Its content is not kept.
    if (known) return this.store.create('emails', id, { ...base, status: 'REVIEW', reviewReason: 'SENDER_NOT_VERIFIED' });
    // Someone at the trucking company may answer from another address.
    const inOurThread = !isAutomatic(message) && (await this.store.list('outbox', { threadId: message.threadId })).some((email) => email.status === 'SENT');
    if (inOurThread || hasAttachment(message)) return this.store.create('emails', id, { ...base, status: 'REVIEW', reviewReason: 'UNKNOWN_SENDER' });
    return this.store.create('emails', id, { ...base, subject: '' });
  }
}
