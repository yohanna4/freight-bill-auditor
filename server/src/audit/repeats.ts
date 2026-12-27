import type { Bill, Charge, PreviousBill } from './types.js';

export const normaliseName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** "UNLOADING FEE....." and "Unloading" are the same fee. */
export const feeKey = (name: string) => normaliseName(name.replace(/[\s.:_-]+$/, '')).replace(/ (?:fee|charge)s?$/, '');

const fingerprint = (charges: Charge[]) =>
  JSON.stringify(
    charges
      .map((charge) => [charge.kind, charge.kind === 'FEE' ? feeKey(charge.name) : '', charge.amountCents].join('|'))
      .sort(),
  );

const sameReference = (a: string, b: string) => normaliseName(a) === normaliseName(b);

export type RepeatResult =
  | { kind: 'FIRST_BILL' }
  | { kind: 'SAME_BILL'; billId: string }
  | { kind: 'DUPLICATE'; billId: string }
  | { kind: 'CORRECTED'; billId: string }
  | { kind: 'CHANGED_AFTER_CLEARED'; billId: string }
  | { kind: 'UNCLEAR' };

/** Question 3: section 5.3 of the design, in the same order as its table. */
export function classifyRepeat(bill: Bill, previousBills: PreviousBill[]): RepeatResult {
  const others = previousBills.filter((previous) => previous.id !== bill.id);
  const sameLoad = others.filter((previous) => sameReference(previous.loadNumber, bill.loadNumber));

  if (sameLoad.length === 0) {
    // One bill number used for two different loads is not something the agent can explain.
    const reused = others.some((previous) => sameReference(previous.billNumber, bill.billNumber));
    return reused ? { kind: 'UNCLEAR' } : { kind: 'FIRST_BILL' };
  }

  const charges = fingerprint(bill.charges);
  const sameCharges = sameLoad.filter((previous) => fingerprint(previous.charges) === charges);
  const sameBill = sameCharges.find((previous) => sameReference(previous.billNumber, bill.billNumber));
  if (sameBill) return { kind: 'SAME_BILL', billId: sameBill.id };
  if (sameCharges[0]) return { kind: 'DUPLICATE', billId: sameCharges[0].id };

  const cleared = sameLoad.find((previous) => previous.status === 'OK_TO_PAY');
  if (cleared) return { kind: 'CHANGED_AFTER_CLEARED', billId: cleared.id };

  const open = sameLoad.filter((previous) => previous.status === 'OPEN');
  if (open.length === 1 && open[0]) return { kind: 'CORRECTED', billId: open[0].id };
  return { kind: 'UNCLEAR' };
}
