import { squash } from '../../audit/confirm.js';
import type { TextDocument } from '../../reader/gemini-reader.js';
import type { ReadDocument } from '../../reader/reading.js';
import { splitBills } from './sections.js';

type ReadBill = NonNullable<ReadDocument['bill']>;

export interface BillInEmail {
  /** The document's number, and the bill's place in it after the first. */
  id: string;
  read: ReadBill;
  documentText: string;
  part: string;
}

const loadsOf = (bill: ReadBill) => bill.loadNumbers.map(squash);
const digits = (amount: string) => amount.replace(/[^\d.]/g, '').replace(/\.00$/, '');

/** The email often repeats the load and total of the bill attached to it. That is not another bill. */
const repeats = (bill: ReadBill, attached: ReadBill) =>
  loadsOf(bill).some((load) => loadsOf(attached).includes(load)) && (bill.charges.length === 0 || digits(bill.total) === digits(attached.total));

/** Every bill in an email: typed in the email itself or attached, with one or more in each document. */
export function billsIn(read: ReadDocument[], documents: TextDocument[]): BillInEmail[] {
  const attached = read.flatMap((item) => (item.bill && item.document > 0 ? [item.bill] : []));
  return documents.flatMap(({ text }, document) => {
    const bills = read.flatMap((item) => (item.bill && item.document === document ? [item.bill] : []))
      .filter((bill) => document > 0 || !attached.some((other) => repeats(bill, other)));
    const [first] = bills;
    if (!first) return [];
    if (bills.length === 1) return [{ id: `${document}`, read: first, documentText: text, part: text }];
    const parts = splitBills(text, bills);
    if (parts) return bills.map((bill, index) => ({ id: index === 0 ? `${document}` : `${document}-${index + 1}`, read: bill, documentText: text, part: parts[index]! }));
    // They cannot be told apart safely, so a person checks them as one.
    return [{ id: `${document}`, read: { ...first, loadNumbers: bills.flatMap((bill) => bill.loadNumbers) }, documentText: text, part: text }];
  });
}
