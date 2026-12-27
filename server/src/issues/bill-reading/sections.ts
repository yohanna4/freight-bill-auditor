import { squash } from '../../audit/confirm.js';
import type { ReadDocument } from '../../reader/reading.js';

type ReadBill = NonNullable<ReadDocument['bill']>;

/** Where a reference stands on its own for the last time before a position. -1 when it does not. */
function lastBefore(text: string, reference: string, from: number, to: number): number {
  const wanted = squash(reference);
  for (let at = wanted ? text.lastIndexOf(wanted, to - wanted.length) : -1; at >= from; at = at === 0 ? -1 : text.lastIndexOf(wanted, at - 1)) {
    if (!/[a-z0-9]/.test(text[at - 1] ?? ' ') && !/[a-z0-9]/.test(text[at + wanted.length] ?? ' ')) return at;
  }
  return -1;
}

/**
 * One text can hold several bills. Returns the part that belongs to each bill, so
 * an amount from one bill can never confirm another. null when the parts are not
 * clearly separate: then a person checks them.
 */
export function splitBills(documentText: string, bills: ReadBill[]): string[] | null {
  const text = squash(documentText);
  const parts: string[] = [];
  let from = 0;
  for (const bill of bills) {
    const lines = [...bill.charges.map((charge) => charge.sourceText), bill.totalSourceText].map(squash);
    const starts = lines.map((line) => (line ? text.indexOf(line, from) : -1));
    const references = [bill.loadNumbers[0] ?? '', bill.billNumber].map((reference) => lastBefore(text, reference, from, Math.min(...starts)));
    if (bill.charges.length === 0 || [...starts, ...references].includes(-1)) return null;
    const end = Math.max(...starts.map((start, index) => start + lines[index]!.length));
    const part = text.slice(Math.min(...references), end);
    const others = bills.flatMap((other) => other.loadNumbers).filter((load) => squash(load) !== squash(bill.loadNumbers[0]!));
    if (bill.loadNumbers.length > 1 || others.some((load) => lastBefore(part, load, 0, part.length) !== -1)) return null;
    parts.push(part);
    from = end;
  }
  return parts;
}
