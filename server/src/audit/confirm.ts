import { amountsIn } from './money.js';
import type { Bill, UnconfirmedReason } from './types.js';

/** Reasons that mean Gemini's copy of a number did not match the document. Many at once may mean a new bill layout. */
export const REJECTED_NUMBERS: readonly string[] = [
  'INVALID_AMOUNT', 'AMOUNT_NOT_IN_DOCUMENT', 'REFERENCE_NOT_IN_DOCUMENT', 'TOTAL_DOES_NOT_ADD_UP', 'CHARGE_TYPE_UNCLEAR',
] satisfies UnconfirmedReason[];

export const squash = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** True when the reference stands on its own, so "482" is not found inside "4821". Give it squashed text. */
export function containsReference(document: string, reference: string): boolean {
  const wanted = squash(reference);
  if (!wanted) return false;
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(document);
}

/**
 * Question 1: can every number be read and confirmed? The AI copied these
 * numbers, so code checks each one against the document before using it.
 * Returns the first problem, or null when everything is confirmed.
 */
export function findUnconfirmed(bill: Bill): UnconfirmedReason | null {
  const document = squash(bill.documentText);
  if (!document) return 'NO_TEXT_IN_DOCUMENT';
  if (bill.charges.length === 0) return 'NO_CHARGES';

  const amounts = [...bill.charges.map((charge) => charge.amountCents), bill.totalCents];
  if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)) return 'INVALID_AMOUNT';

  const lines = [
    ...bill.charges.map((charge) => ({ text: charge.sourceText, cents: charge.amountCents })),
    { text: bill.totalSourceText, cents: bill.totalCents },
  ];
  for (const line of lines) {
    const source = squash(line.text);
    if (!source || !document.includes(source) || !amountsIn(line.text).includes(line.cents)) {
      return 'AMOUNT_NOT_IN_DOCUMENT';
    }
  }

  // A fuel line sorted as another kind of charge would be compared with the wrong price.
  const saysFuel = (text: string) => /\b(?:fuel|fsc|diesel)\b/i.test(text);
  if (bill.charges.some((charge) => (charge.kind === 'FUEL') !== saysFuel(charge.sourceText))) return 'CHARGE_TYPE_UNCLEAR';

  if (!containsReference(document, bill.billNumber) || !containsReference(document, bill.loadNumber)) {
    return 'REFERENCE_NOT_IN_DOCUMENT';
  }

  const sum = bill.charges.reduce((total, charge) => total + charge.amountCents, 0);
  return sum === bill.totalCents ? null : 'TOTAL_DOES_NOT_ADD_UP';
}
