import { Inject, Injectable } from '@nestjs/common';
import { GMAIL, type Gmail } from '../gmail/gmail.client.js';
import { JobsService } from '../jobs/jobs.service.js';
import { HISTORY, safeId, STORE, type Store } from '../store/store.js';
import { PickUp } from './pick-up.service.js';

/**
 * Clears what the agent did, so the same demo can be shown again. Loads, prices, settings
 * and the Gmail connections stay. Issue numbers go on, because an email that was sent is
 * found again by its issue number.
 */
@Injectable()
export class StartOver {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(GMAIL) private readonly gmail: Pick<Gmail, 'profile'>,
    @Inject(JobsService) private readonly jobs: Pick<JobsService, 'alone'>,
    @Inject(PickUp) private readonly pickUp: Pick<PickUp, 'busy'>,
  ) {}

  /** BUSY while a check runs, or while an email is still on its way in or out. Safe to press again after a failure. */
  async run(): Promise<'DONE' | 'BUSY'> {
    if (this.pickUp.busy) return 'BUSY';
    const done = await this.jobs.alone(async () => {
      if ((await this.store.list('outbox', { status: 'SENDING' })).length > 0) return false;
      // First, so that emails from before now are never read again.
      const { historyId } = await this.gmail.profile();
      const connection = await this.store.get('gmail', 'connection');
      if (connection) await this.store.put('gmail', 'connection', { ...connection, historyId });
      // A demo may have added a fee or a proof to a load, or a whole load.
      for (const load of await this.store.list('loads')) {
        if (load.addedBy) await this.store.transaction(async (transaction) => transaction.remove('loads', safeId(load.loadNumber)));
        else if (load.agreements.length > 1 || load.proof) {
          await this.store.put('loads', safeId(load.loadNumber), { ...load, agreements: load.agreements.slice(0, 1), proof: null });
        }
      }
      for (const collection of HISTORY) await this.store.clear(collection);
      return true;
    });
    return done ? 'DONE' : 'BUSY';
  }
}
