/**
 * Money is always whole cents. Prices per gallon and per mile are whole mills
 * (a tenth of a cent). Nothing here uses fractions, so nothing drifts.
 */

/** Divides two non-negative whole numbers and rounds halves up. */
export function divideRounded(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || numerator < 0 || denominator <= 0) {
    throw new RangeError('divideRounded needs a non-negative whole number and a positive whole divisor');
  }
  const remainder = numerator % denominator;
  const whole = (numerator - remainder) / denominator;
  return remainder * 2 >= denominator ? whole + 1 : whole;
}

const AMOUNT = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{2}))?$/;

/** "1,686.22" -> 168622. Returns null for anything that is not a plain dollar amount. */
export function parseCents(text: string): number | null {
  const match = AMOUNT.exec(text);
  if (!match) return null;
  const [dollars = ''] = text.replaceAll(',', '').split('.');
  const cents = Number(dollars) * 100 + Number(match[1] ?? '0');
  return Number.isSafeInteger(cents) ? cents : null;
}

/** 168622 -> "$1,686.22" */
export function formatCents(cents: number): string {
  const absolute = Math.abs(cents);
  const dollars = Math.trunc(absolute / 100).toLocaleString('en-US');
  return `${cents < 0 ? '-' : ''}$${dollars}.${String(absolute % 100).padStart(2, '0')}`;
}

/**
 * Finds the dollar amounts written in a piece of text. A bare whole number such
 * as "620" is ignored, because it could be miles or a load number. Negative
 * amounts are ignored too, so a credit is never read as a charge.
 */
export function amountsIn(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(/((?:- (?=\$)|[-(])?\$?-?\s?)(\d[\d,]*(?:\.\d+)?)/g)) {
    const before = match[1] ?? '';
    const number = (match[2] ?? '').replace(/,+$/, '');
    // "-75.00" and "(75.00)" are credits. In "Fuel - 75.00" the dash only separates.
    if (/[-(]/.test(before) && !before.startsWith('- ')) continue;
    if (!before.includes('$') && !number.includes('.')) continue;
    const cents = parseCents(number);
    if (cents !== null) found.push(cents);
  }
  return found;
}
