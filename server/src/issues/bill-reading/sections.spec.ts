import { describe, expect, it } from 'vitest';
import type { ReadDocument } from '../../reader/reading.js';
import { splitBills } from './sections.js';

describe('separating bills in one text', () => {
  const bill = (load: string, ...lines: string[]): NonNullable<ReadDocument['bill']> => ({
    carrierName: 'x', billNumber: `B-${load}`, loadNumbers: [load], total: '1.00', totalSourceText: lines.at(-1)!,
    charges: lines.slice(0, -1).map((sourceText) => ({ kind: 'TRIP', name: 'Trip', amount: '1.00', sourceText })),
  });
  it('gives each bill its own part, even with the same lines', () => {
    const text = 'Loads 1111 and 2222\nB-1111 load 1111\nTrip $5.00\nTotal $5.00\nB-2222 load 2222\nTrip $5.00\nTotal $5.00';
    expect(splitBills(text, [bill('1111', 'Trip $5.00', 'Total $5.00'), bill('2222', 'Trip $5.00', 'Total $5.00')])).toEqual([
      'b-1111 load 1111 trip $5.00 total $5.00', 'b-2222 load 2222 trip $5.00 total $5.00',
    ]);
  });
  it.each([
    ['amounts are swapped between bills', 'B-1111 load 1111 Trip $5.00 Total $5.00 B-2222 load 2222 Trip $9.00 Total $9.00', [bill('1111', 'Trip $9.00', 'Total $9.00'), bill('2222', 'Trip $5.00', 'Total $5.00')]],
    ['one table holds both', 'B-1111 load 1111 B-2222 load 2222 Trip $5.00 Trip $9.00 Total $14.00', [bill('1111', 'Trip $5.00', 'Total $14.00'), bill('2222', 'Trip $9.00', 'Total $14.00')]],
    ['a load number is only part of another', 'N-1 load 11112 Trip $5.00 Total $5.00', [{ ...bill('1111', 'Trip $5.00', 'Total $5.00'), billNumber: 'N-1' }]],
    ['there are no charges', 'B-1111 load 1111 Total $5.00', [bill('1111', 'Total $5.00')]],
  ])('refuses when %s', (_, text, bills) => expect(splitBills(text, bills)).toBeNull());
});
