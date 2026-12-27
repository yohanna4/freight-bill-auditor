import { divideRounded } from './money.js';
import type { DieselPrice, DieselPrices, FuelCalculation, FuelCause, FuelTerms } from './types.js';

/** Turns mills per mile into whole cents for the trip. */
const forMiles = (rateMills: number, miles: number) => divideRounded(rateMills * miles, 10);

/** Mills per mile. Diesel below the base price means no fuel charge, never a negative one. */
function ratePerMile(priceMills: number, basePriceMills: number, terms: FuelTerms): number {
  return divideRounded(Math.max(0, priceMills - basePriceMills) * 10, terms.milesPerGallonTenths);
}

export function calculateFuel(terms: FuelTerms, price: DieselPrice): FuelCalculation {
  const ratePerMileMills = ratePerMile(price.priceMills, terms.basePriceMills, terms);
  return {
    priceMills: price.priceMills,
    publishedAt: price.publishedAt,
    ratePerMileMills,
    miles: terms.miles,
    amountCents: forMiles(ratePerMileMills, terms.miles),
  };
}

/**
 * The latest price published at pickup, and the one before it. Returns null when
 * a newer price might exist that has not been fetched, so the bill waits
 * instead of using a price that may be wrong.
 */
export function pricesAtPickup(
  diesel: DieselPrices,
  pickupAt: string,
): { current: DieselPrice; previous: DieselPrice | null } | null {
  const pickup = Date.parse(pickupAt);
  const completeUntil = Date.parse(diesel.completeUntil);
  if (Number.isNaN(pickup) || Number.isNaN(completeUntil) || completeUntil < pickup) return null;
  const published = diesel.prices
    .filter((price) => Date.parse(price.publishedAt) <= pickup)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const [current, previous] = published;
  return current ? { current, previous: previous ?? null } : null;
}

/**
 * Recalculates the charge with each common mistake and looks for an exact match.
 * Names a cause only when exactly one mistake explains the amount.
 */
export function findFuelCause(
  billedCents: number,
  terms: FuelTerms,
  current: DieselPrice,
  previous: DieselPrice | null,
): FuelCause | null {
  const mistakes: [FuelCause, number][] = [
    ['BASE_PRICE_NOT_SUBTRACTED', forMiles(ratePerMile(current.priceMills, 0, terms), terms.miles)],
    [
      'RATE_NOT_ROUNDED',
      divideRounded(Math.max(0, current.priceMills - terms.basePriceMills) * terms.miles, terms.milesPerGallonTenths),
    ],
  ];
  if (previous) mistakes.push(['PREVIOUS_WEEK_PRICE', calculateFuel(terms, previous).amountCents]);
  const matches = mistakes.filter(([, amount]) => amount === billedCents);
  return matches.length === 1 ? (matches[0]?.[0] ?? null) : null;
}
