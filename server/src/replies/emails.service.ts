import { Inject, Injectable } from '@nestjs/common';
import { emailSummary } from '../inbox/email-summary.js';
import { STORE, type Store } from '../store/store.js';
import { canLink, RepliesService } from './replies.service.js';

@Injectable()
export class EmailsService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(RepliesService) private readonly replies: RepliesService,
  ) {}

  /** Unknown or unverified senders, and anything that is not a bill. The newest is first. */
  async toReview() {
    const emails = (await this.store.list('emails', { status: 'REVIEW' })).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const linkable = new Map<string, { id: string; title: string }[]>();
    for (const from of new Set(emails.filter(canLink).map((email) => email.from))) {
      linkable.set(from, (await this.replies.candidates({ from })).map(({ id, title }) => ({ id, title })));
    }
    return emails.map((email) => ({ ...emailSummary(email), canBeAbout: canLink(email) ? linkable.get(email.from) ?? [] : [] }));
  }

  /** Returns false when it was not waiting for a person. */
  markSeen(id: string, person: string): Promise<boolean> {
    return this.store.transaction(async (transaction) => {
      const email = await transaction.get('emails', id);
      if (email?.status !== 'REVIEW') return false;
      transaction.put('emails', id, { ...email, status: 'DONE', seenBy: person });
      return true;
    });
  }
}
