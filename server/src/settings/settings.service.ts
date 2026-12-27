import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../config/config.js';
import type { Change } from './dto/change-settings.dto.js';
import type { Records } from '../store/records.js';
import { STORE, type Store } from '../store/store.js';

export type Settings = Records['settings'];
export const DEFAULT_SETTINGS: Settings = { limitCents: 20000, automaticSending: false, paused: false, changedBy: null, changedAt: null };
@Injectable()
export class SettingsService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async current(): Promise<Settings> {
    return { ...DEFAULT_SETTINGS, ...(await this.store.get('settings', 'current')) };
  }

  /** The settings, and how often people changed the agent's emails. That helps to decide on automatic sending. */
  async withEmailCounts() {
    const events = await this.store.list('events');
    const count = (what: string) => events.filter((event) => event.what === what).length;
    const emailsChanged = count('Edited and approved the email') + count('Rejected the email');
    return { ...(await this.current()), emailsDecided: count('Approved the email') + emailsChanged, emailsChanged };
  }

  change(change: Change, by: string): Promise<Settings> {
    return this.store.transaction(async (transaction) => {
      const before = await transaction.get('settings', 'current');
      const after = { ...DEFAULT_SETTINGS, ...before, ...change, changedBy: by, changedAt: this.now().toISOString() };
      transaction.put('settings', 'current', after);
      return after;
    });
  }
}
