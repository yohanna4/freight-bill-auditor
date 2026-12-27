import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SampleBill } from './samples.js';

/**
 * The trucking company's side of the main example, FB-108. The words follow
 * section 5.2 of the design: they fix the fuel, and say the fee was agreed.
 */
export const partlyAgree = {
  body: 'Hi,\n\nYou are right about the fuel, we will correct it. You agreed to the unloading fee on the phone. The receipt is attached.\n\nThank you,\nBluebird Haulage',
  points: {
    Fuel: ['AGREES', 'You are right about the fuel, we will correct it.'],
    Unloading: ['DISAGREES', 'You agreed to the unloading fee on the phone.'],
  } satisfies Record<string, ['AGREES' | 'DISAGREES', string]>,
  receipt: {
    filename: '08-unloading-receipt.pdf',
    lines: ['UNLOADING RECEIPT', 'Load 4821, December 24, 2026', 'Unloading by hand, 2 workers', 'Paid by driver: $75.00', 'Approved by phone: Miller Supply Co. shipping desk'],
  },
};

const bill = (billNumber: string, fuel: string, total: string, fee: boolean): SampleBill => ({
  carrierId: 'bluebird', billNumber, loadNumber: '4821', layout: 'table', total,
  lines: [
    { kind: 'TRIP', name: 'Trip price', amount: '1,450.00' }, { kind: 'FUEL', name: 'Fuel surcharge', amount: fuel },
    ...(fee ? [{ kind: 'FEE' as const, name: 'Unloading fee', amount: '75.00' }] : []),
  ],
});

export interface ReplySample {
  id: string;
  bill: SampleBill;
  proof?: undefined;
}
export const replySamples: ReplySample[] = [
  /** With the agreed fee and the right fuel charge. */
  { id: '27-corrected-with-fee', bill: bill('BH-2291-A', '236.22', '1,761.22', true) },
  /** Without the fee, for when nobody agreed to it. */
  { id: '28-corrected-no-fee', bill: bill('BH-2291-B', '236.22', '1,686.22', false) },
  /** Still wrong: only the fee was removed. */
  { id: '29-still-wrong', bill: bill('BH-2291-C', '259.78', '1,709.78', false) },
];

export const replyFile = (filename: string) => ({ filename, bytes: new Uint8Array(readFileSync(join(import.meta.dirname, 'pdfs', filename))) });
