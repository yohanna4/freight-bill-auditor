import type { AuditInput, Bill, Charge, Load } from './types.js';
import { formatCents } from './money.js';

export const charge = (kind: Charge['kind'], name: string, amountCents: number): Charge => ({
  kind,
  name,
  amountCents,
  sourceText: `${name} ${formatCents(amountCents)}`,
});

export function makeBill(charges: Charge[], changes: Partial<Bill> = {}): Bill {
  const totalCents = changes.totalCents ?? charges.reduce((sum, line) => sum + line.amountCents, 0);
  const billNumber = changes.billNumber ?? 'BH-2291';
  const loadNumber = changes.loadNumber ?? '4821';
  const totalSourceText = `Total due ${formatCents(totalCents)}`;
  return {
    id: 'bill-1',
    billNumber,
    carrierId: 'bluebird',
    loadNumber,
    charges,
    totalCents,
    totalSourceText,
    documentText: [`Invoice ${billNumber}`, `Load ${loadNumber}`, ...charges.map((c) => c.sourceText), totalSourceText].join('\n'),
    ...changes,
  };
}

export const agreedLoad = (): Load => ({
  loadNumber: '4821',
  carrierId: 'bluebird',
  pickupAt: '2026-12-23T14:00:00Z',
  agreement: {
    tripPriceCents: 145000,
    fuel: { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 620 },
    fees: [],
  },
  proof: { loadNumber: '4821', deliveredOn: '2026-12-24' },
});

export const correctCharges = () => [charge('TRIP', 'Trip price', 145000), charge('FUEL', 'Fuel surcharge', 23622)];

export const fb108Charges = () => [
  charge('TRIP', 'Trip price', 145000),
  charge('FUEL', 'Fuel surcharge', 25978),
  charge('FEE', 'Unloading', 7500),
];

/** A correct bill unless something is changed. Publication dates are examples. */
export const makeInput = (changes: Partial<AuditInput> = {}): AuditInput => ({
  bill: makeBill(correctCharges()),
  load: agreedLoad(),
  previousBills: [],
  diesel: {
    prices: [
      { publishedAt: '2026-12-15T15:00:00Z', priceMills: 5015 },
      { publishedAt: '2026-12-22T15:00:00Z', priceMills: 4786 },
    ],
    completeUntil: '2026-12-24T00:00:00Z',
  },
  settings: { limitCents: 20000, automaticSending: true },
  ...changes,
});
