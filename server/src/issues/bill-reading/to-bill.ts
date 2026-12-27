import { containsReference, squash } from '../../audit/confirm.js';
import { amountsIn, parseCents } from '../../audit/money.js';
import { normaliseName } from '../../audit/repeats.js';
import type { Bill, DeliveryProof } from '../../audit/types.js';
import { parsePrintedDate } from '../../reader/dates.js';
import type { ReadDocument } from '../../reader/reading.js';
import type { TextDocument } from '../../reader/gemini-reader.js';
import { newText } from '../../inbox/new-text.js';
import type { CarrierRecord, EmailRecord } from '../../store/records.js';

export const UNKNOWN_CARRIER = 'unknown';

/** The parts of an email that have text, in the order Gemini receives them. */
export const readableDocuments = (email: EmailRecord): TextDocument[] => [
  // In a reply, our own email is quoted below. It is not something they said.
  { label: 'Email', text: `${email.subject}\n${email.replyTo?.length ? newText(email.bodyText) : email.bodyText}` },
  ...email.attachments.flatMap((item) => (item.text === null ? [] : [{ label: item.filename, text: item.text }])),
];

/**
 * Fake "our bank details changed" emails are a common way to steal payments. This
 * looks only for a change, because many normal bills list a bank account.
 */
export function mentionsBankChange(text: string): boolean {
  const bank = String.raw`(?:bank(?:ing)?|account (?:number|details)|routing|payment (?:details|instructions)|remittance)`;
  const change = String.raw`(?:new|chang\w*|updat\w*|different|switch\w*|moved)`;
  return new RegExp(String.raw`\b(?:${bank}\b[^.!?]{0,60}\b${change}|${change}\b[^.!?]{0,60}\b${bank})\b`, 'i').test(text);
}

/**
 * True when text may hold a bill, so it is worth a Gemini request. Someone who types
 * a bill may leave out the dollar sign.
 */
export const mayHoldBill = (text: string) => amountsIn(text).length > 0 || /\b(?:total|amount due|invoice amount)\b\D{0,20}\d{2}/i.test(text);

/** An amount that cannot be read becomes -1, which the audit refuses. */
const toCents = (printed: string) => parseCents(printed.replace(/^\s*(?:USD)?\s*\$?\s*/i, '').trim()) ?? -1;

export function toBill(
  id: string,
  read: NonNullable<ReadDocument['bill']>,
  documentText: string,
  /** The part of the document that belongs to this bill. */
  part: string,
  carriersAtAddress: CarrierRecord[],
): { bill: Bill; carrierName: string } {
  // The company name must be printed on the bill and belong to the address that sent it.
  const printed = containsReference(squash(documentText), read.carrierName);
  const carrier = printed
    ? carriersAtAddress.find((candidate) => normaliseName(candidate.name) === normaliseName(read.carrierName))
    : undefined;
  return {
    carrierName: carrier?.name ?? 'A trucking company',
    bill: {
      id,
      billNumber: read.billNumber,
      carrierId: carrier?.id ?? UNKNOWN_CARRIER,
      loadNumber: read.loadNumbers[0] ?? '',
      charges: read.charges.map((charge) => ({
        kind: charge.kind,
        name: charge.name,
        amountCents: toCents(charge.amount),
        sourceText: charge.sourceText,
      })),
      totalCents: toCents(read.total),
      totalSourceText: read.totalSourceText,
      documentText: part,
    },
  };
}

/** Returns null when the load number or the date cannot be confirmed in the document. */
export function toProof(read: NonNullable<ReadDocument['proof']>, documentText: string): DeliveryProof | null {
  const document = squash(documentText);
  if (!containsReference(document, read.loadNumber) || !containsReference(document, read.deliveredDate)) return null;
  const deliveredOn = parsePrintedDate(read.deliveredDate);
  return deliveredOn ? { loadNumber: read.loadNumber, deliveredOn } : null;
}
