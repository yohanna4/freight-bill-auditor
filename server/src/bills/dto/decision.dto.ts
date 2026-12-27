import { MAX_EMAIL_LENGTH } from '../../disputes/disputes.service.js';
import { CHOICES, type Choice } from '../../issues/choices.js';
import type { AgreedPrice } from '../../issues/issues.service.js';
import { isRecord, ParsePipe } from '../../shared/parse.pipe.js';

/** The version the person was looking at. An older one is refused. */
export interface VersionDto {
  version: number;
}
export interface AnswerDto extends VersionDto {
  choice: Choice;
}
export interface ApproveDto extends VersionDto {
  /** The person's own text, or null when they changed nothing. */
  text: string | null;
}

export interface PriceDto extends VersionDto {
  price: AgreedPrice;
}

const versionOf = (body: unknown) => (isRecord(body) && Number.isInteger(body.version) ? { version: body.version as number } : null);

export const versionPipe = new ParsePipe<VersionDto>(versionOf, 'Send a version');

export const answerPipe = new ParsePipe<AnswerDto>((body) => {
  const version = versionOf(body);
  const choice = CHOICES.find((name) => isRecord(body) && name === body.choice);
  return version && choice ? { ...version, choice } : null;
}, 'Send a version and a choice');

export const approvePipe = new ParsePipe<ApproveDto>((body) => {
  const version = versionOf(body);
  if (!version || !isRecord(body)) return null;
  if (body.text === undefined) return { ...version, text: null };
  return typeof body.text === 'string' && body.text.trim() && body.text.length <= MAX_EMAIL_LENGTH ? { ...version, text: body.text } : null;
}, `Send a version, and an email of 1 to ${MAX_EMAIL_LENGTH} characters if it was changed`);

const MAX_CENTS = 10_000_000;
const whole = (value: unknown, least: number, most: number): value is number => Number.isInteger(value) && (value as number) >= least && (value as number) <= most;
/** With the offset, so the day of pickup stays the day the person meant. */
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00[+-]\d{2}:\d{2}$/;

/** What was agreed for a load. Returns null for anything that cannot be a real agreement. */
export const pricePipe = new ParsePipe<PriceDto>((body) => {
  const version = versionOf(body);
  if (!version || !isRecord(body)) return null;
  const { pickupAt, tripPriceCents, fuel, fees } = body;
  if (typeof pickupAt !== 'string' || !TIME.test(pickupAt) || Number.isNaN(Date.parse(pickupAt))) return null;
  if (!whole(tripPriceCents, 1, MAX_CENTS) || !Array.isArray(fees) || fees.length > 20) return null;
  const agreedFees = fees.flatMap((fee: unknown) =>
    (isRecord(fee) && typeof fee.name === 'string' && fee.name.trim() && fee.name.length <= 100 && whole(fee.amountCents, 1, MAX_CENTS)
      ? [{ name: fee.name.trim(), amountCents: fee.amountCents }] : []));
  if (agreedFees.length !== fees.length) return null;
  if (fuel === null) return { ...version, price: { pickupAt, agreement: { tripPriceCents, fuel, fees: agreedFees } } };
  if (!isRecord(fuel) || !whole(fuel.basePriceMills, 0, 20_000) || !whole(fuel.milesPerGallonTenths, 10, 300) || !whole(fuel.miles, 1, 10_000)) return null;
  const { basePriceMills, milesPerGallonTenths, miles } = fuel;
  return { ...version, price: { pickupAt, agreement: { tripPriceCents, fuel: { basePriceMills, milesPerGallonTenths, miles }, fees: agreedFees } } };
}, 'Send a version, a pickup time, a trip price, the fuel terms and the fees');
