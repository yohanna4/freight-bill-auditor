import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../config/config.js';
import { FETCH_PRICES, type FetchWeeklyPrices } from './eia.client.js';
import type { DieselPrice, DieselPrices } from '../audit/types.js';
import { STORE, type Store } from '../store/store.js';

const HOUR = 3_600_000;
/** A new price comes out once a week, so checking every hour is enough. */
const CHECK_EVERY = HOUR;

@Injectable()
export class PricesService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(FETCH_PRICES) private readonly fetchPrices: FetchWeeklyPrices,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async saved(): Promise<DieselPrices> {
    const [prices, check] = await Promise.all([this.store.list('dieselPrices'), this.store.get('dieselChecks', 'latest')]);
    return { prices, completeUntil: check?.completeUntil ?? '' };
  }

  /** The newest price that is out. null when none is saved yet. */
  async latest(): Promise<DieselPrice | null> {
    const now = this.now().getTime();
    const out = (await this.store.list('dieselPrices')).filter(({ publishedAt }) => Date.parse(publishedAt) <= now);
    const [newest] = out.sort((a, b) => b.period.localeCompare(a.period));
    return newest ? { priceMills: newest.priceMills, publishedAt: newest.publishedAt } : null;
  }

  /** Saves new prices. Saved prices are kept when EIA cannot be reached. */
  async refresh(): Promise<void> {
    const startedAt = this.now();
    const last = await this.store.get('dieselChecks', 'latest');
    if (last && startedAt.getTime() - Date.parse(last.completeUntil) < CHECK_EVERY) return;
    for (const { period, priceMills } of await this.fetchPrices()) {
      await this.store.create('dieselPrices', period, { period, priceMills, publishedAt: publishedAt(period, last?.completeUntil ?? null) });
    }
    await this.store.put('dieselChecks', 'latest', { completeUntil: startedAt.toISOString() });
  }
}

/**
 * EIA gives the week but not the time of publication. Prices usually come out on
 * Tuesday. If the agent looked after that and the price was not there yet, as in
 * a holiday week, it counts as published only after that look.
 */
function publishedAt(period: string, lastLook: string | null): string {
  const usual = new Date(Date.parse(`${period}T14:00:00Z`) + 24 * HOUR).toISOString();
  return lastLook && lastLook > usual ? lastLook : usual;
}
