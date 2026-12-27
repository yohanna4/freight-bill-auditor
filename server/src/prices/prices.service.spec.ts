import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../test/memory.store.js';
import { PricesService } from './prices.service.js';

describe('saved diesel prices', () => {
  it('keeps the first saved time, and treats a late price as published when it was first seen', async () => {
    const store = new MemoryStore();
    let now = new Date('2026-12-22T20:00:00Z');
    let answer = [{ period: '2026-12-14', priceMills: 5015 }];
    const prices = new PricesService(store, async () => answer, () => now);
    await prices.refresh();
    now = new Date('2026-12-23T16:00:00Z');
    answer = [{ period: '2026-12-21', priceMills: 4786 }, ...answer];
    await prices.refresh();
    const saved = (await prices.saved()).prices;
    expect(saved.map((price) => [price.priceMills, price.publishedAt])).toEqual([
      [5015, '2026-12-15T14:00:00.000Z'], [4786, '2026-12-22T20:00:00.000Z'],
    ]);
  });
  it('gives the newest price that is already out', async () => {
    let now = new Date('2026-12-22T13:00:00Z');
    const answer = [{ period: '2026-12-21', priceMills: 4786 }, { period: '2026-12-14', priceMills: 5015 }];
    const prices = new PricesService(new MemoryStore(), async () => answer, () => now);
    expect(await prices.latest()).toBeNull();
    await prices.refresh();
    expect((await prices.latest())?.priceMills).toBe(5015);
    now = new Date('2026-12-22T15:00:00Z');
    expect(await prices.latest()).toEqual({ priceMills: 4786, publishedAt: '2026-12-22T14:00:00.000Z' });
  });
});
