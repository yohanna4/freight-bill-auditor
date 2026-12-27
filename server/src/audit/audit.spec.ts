import { describe, expect, it } from 'vitest';
import { auditBill } from './audit.js';
import { calculateFuel, findFuelCause } from './fuel.js';
import type { AuditInput, Bill, Charge, PreviousBill } from './types.js';
import { agreedLoad, charge, correctCharges, fb108Charges, makeBill, makeInput } from './audit.fixtures.js';

const auto = { limitCents: 20000, automaticSending: true };
const withCharges = (charges: Charge[], changes: Partial<AuditInput> = {}) =>
  auditBill(makeInput({ bill: makeBill(charges), ...changes }));
const trip = (cents: number) => [charge('TRIP', 'Trip price', cents), charge('FUEL', 'Fuel surcharge', 23622)];
const previous = (changes: Partial<PreviousBill> = {}): PreviousBill => ({
  id: 'bill-0', billNumber: 'BH-2291', loadNumber: '4821', charges: fb108Charges(), status: 'OPEN', ...changes,
});

describe('FB-108, the example in section 5.2', () => {
  it('finds $98.56 too much and names the fuel mistake', () => {
    const result = withCharges(fb108Charges());
    expect(result.decision).toEqual({ action: 'DISPUTE', needsApproval: false, overchargeCents: 9856 });
    expect(result.expected).toMatchObject({ fuelCents: 23622, totalCents: 168622, fuelCalculation: { ratePerMileMills: 381 } });
    expect(result.findings).toMatchObject([
      { type: 'FUEL_WRONG', agreedCents: 23622, billedCents: 25978, differenceCents: 2356, cause: 'PREVIOUS_WEEK_PRICE' },
      { type: 'FEE_NOT_AGREED', agreedCents: 0, billedCents: 7500, differenceCents: 7500, cause: null },
    ]);
  });

  it('expects $1,761.22 after staff confirm the fee, and clears the corrected bill', () => {
    const load = agreedLoad();
    load.agreement!.fees.push({ name: 'Unloading', amountCents: 7500 });
    const first = withCharges(fb108Charges(), { load });
    expect(first.expected?.totalCents).toBe(176122);
    expect(first.decision).toMatchObject({ action: 'DISPUTE', overchargeCents: 2356 });

    const corrected = withCharges([...correctCharges(), charge('FEE', 'Unloading', 7500)], { load, previousBills: [previous()] });
    expect(corrected).toMatchObject({ decision: { action: 'OK_TO_PAY' }, replacesBillId: 'bill-0', findings: [] });
  });
});

describe('question 1: numbers are confirmed', () => {
  const changed = (changes: Partial<Bill>) => auditBill(makeInput({ bill: makeBill(correctCharges(), changes) })).decision;
  it.each<[string, Partial<Bill>, string]>([
    ['a scan', { documentText: ' \n ' }, 'NO_TEXT_IN_DOCUMENT'],
    ['a total that does not add up', { totalCents: 168623 }, 'TOTAL_DOES_NOT_ADD_UP'],
    ['a negative total', { totalCents: -1 }, 'INVALID_AMOUNT'],
    ['a fraction of a cent', { totalCents: 0.5 }, 'INVALID_AMOUNT'],
  ])('asks a person about %s', (_, changes, reason) => {
    expect(changed(changes)).toEqual({ action: 'ASK_PERSON', reason });
  });
  it('asks a person when a bill has no charges', () => {
    expect(withCharges([]).decision).toEqual({ action: 'ASK_PERSON', reason: 'NO_CHARGES' });
  });
  it('asks a person when the AI returns a number that is not in the document', () => {
    const bill = makeBill(fb108Charges());
    bill.charges[1]!.amountCents = 23622;
    expect(auditBill(makeInput({ bill })).decision).toEqual({ action: 'ASK_PERSON', reason: 'AMOUNT_NOT_IN_DOCUMENT' });
  });
  it('asks a person when the AI invents the source text', () => {
    const bill = makeBill(fb108Charges());
    bill.charges[1] = charge('FUEL', 'Fuel surcharge', 23622);
    expect(auditBill(makeInput({ bill })).decision).toEqual({ action: 'ASK_PERSON', reason: 'AMOUNT_NOT_IN_DOCUMENT' });
  });
  it('does not confirm load 482 from load 4821', () => {
    const bill = { ...makeBill(correctCharges()), loadNumber: '482' };
    expect(auditBill(makeInput({ bill })).decision).toEqual({ action: 'ASK_PERSON', reason: 'REFERENCE_NOT_IN_DOCUMENT' });
  });
});

describe('extra reading checks', () => {
  it('asks a person when a fuel line is sorted as a fee', () => {
    const charges = [charge('TRIP', 'Trip price', 145000), charge('FEE', 'Fuel surcharge', 23622)];
    expect(withCharges(charges).decision).toEqual({ action: 'ASK_PERSON', reason: 'CHARGE_TYPE_UNCLEAR' });
  });
  it('treats "Unloading fee" and "Unloading" as one fee', () => {
    const load = agreedLoad();
    load.agreement!.fees.push({ name: 'Unloading', amountCents: 7500 });
    expect(withCharges([...correctCharges(), charge('FEE', 'Unloading fee', 7500)], { load }).decision.action).toBe('OK_TO_PAY');
  });
  it('accepts a delivery on the day of pickup', () => {
    const load = { ...agreedLoad(), proof: { loadNumber: '4821', deliveredOn: '2026-12-23' } };
    expect(auditBill(makeInput({ load })).decision.action).toBe('OK_TO_PAY');
  });
});

describe('question 2: an agreed price', () => {
  it('asks shipping staff when the load or price is missing', () => {
    expect(auditBill(makeInput({ load: null })).decision).toEqual({ action: 'ASK_SHIPPING_STAFF', reason: 'LOAD_NOT_FOUND' });
    expect(auditBill(makeInput({ load: { ...agreedLoad(), agreement: null } })).decision)
      .toEqual({ action: 'ASK_SHIPPING_STAFF', reason: 'NO_AGREED_PRICE' });
  });
  it('asks a person when another trucking company bills the load', () => {
    expect(auditBill(makeInput({ load: { ...agreedLoad(), carrierId: 'other' } })).decision)
      .toEqual({ action: 'ASK_PERSON', reason: 'DIFFERENT_TRUCKING_COMPANY' });
  });
});

describe('question 3: repeated bills', () => {
  const same = { charges: correctCharges() };
  it.each<[string, Partial<PreviousBill>[], unknown]>([
    ['links the same bill', [same], { action: 'LINK_TO_EXISTING', billId: 'bill-0' }],
    ['stops a new number with the same charges', [{ ...same, billNumber: 'BH-1' }], { action: 'STOP_DUPLICATE', duplicateOfBillId: 'bill-0' }],
    ['stops it after the first is cleared too', [{ ...same, billNumber: 'BH-1', status: 'OK_TO_PAY' }], { action: 'STOP_DUPLICATE', duplicateOfBillId: 'bill-0' }],
    ['accepts a correction of an open bill', [{}], { action: 'OK_TO_PAY' }],
    ['warns when a cleared bill changes', [{ status: 'OK_TO_PAY' }], { action: 'WARN_ALREADY_CLEARED', billId: 'bill-0' }],
    ['asks when two bills are open', [{}, { id: 'bill-00', billNumber: 'BH-9' }], { action: 'ASK_PERSON', reason: 'UNCLEAR_REPEAT_BILL' }],
    ['asks when a bill number is reused for another load', [{ loadNumber: '4000' }], { action: 'ASK_PERSON', reason: 'UNCLEAR_REPEAT_BILL' }],
    ['ignores bills for other loads', [{ loadNumber: '4000', billNumber: 'BH-1' }], { action: 'OK_TO_PAY' }],
  ])('%s', (_, list, decision) => {
    expect(auditBill(makeInput({ previousBills: list.map(previous) })).decision).toEqual(decision);
  });
  it('does not care about the order of the charges', () => {
    const result = auditBill(makeInput({ previousBills: [previous({ billNumber: 'BH-1', charges: correctCharges().reverse() })] }));
    expect(result.decision.action).toBe('STOP_DUPLICATE');
  });
});

describe('questions 4 to 6: differences, limit and approval', () => {
  it('asks a person when a charge is too low, even if another is equally too high', () => {
    const result = withCharges([charge('TRIP', 'Trip price', 142500), charge('FUEL', 'Fuel surcharge', 26122)]);
    expect(result.decision).toEqual({ action: 'ASK_PERSON', reason: 'CHARGE_TOO_LOW' });
    expect(result.findings).toHaveLength(2);
  });
  it('notices a missing charge', () => {
    expect(withCharges([charge('TRIP', 'Trip price', 145000)]).findings)
      .toMatchObject([{ type: 'FUEL_WRONG', billedCents: 0, differenceCents: -23622 }]);
  });
  it('catches the same charge listed twice', () => {
    expect(withCharges([...correctCharges(), charge('FUEL', 'Fuel surcharge', 23622)]).decision)
      .toMatchObject({ action: 'DISPUTE', overchargeCents: 23622 });
  });
  it.each([[99, 'OK_TO_PAY'], [100, 'DISPUTE'], [101, 'DISPUTE'], [-99, 'OK_TO_PAY'], [-100, 'ASK_PERSON']])(
    'a difference of %i cents leads to %s', (difference, action) => {
      expect(withCharges(trip(145000 + difference)).decision.action).toBe(action);
    });
  it('records a tiny difference', () => {
    expect(withCharges(trip(145099)).findings).toMatchObject([{ status: 'RECORDED', differenceCents: 99 }]);
  });
  it('adds small differences up as sizes', () => {
    const result = withCharges([charge('TRIP', 'Trip price', 145050), charge('FUEL', 'Fuel surcharge', 23572)]);
    expect(result.decision.action).toBe('ASK_PERSON');
  });
  it.each([[19999, false], [20000, false], [20001, true]])('%i cents over, approval needed: %s', (over, needsApproval) => {
    expect(withCharges(trip(145000 + over)).decision).toEqual({ action: 'DISPUTE', needsApproval, overchargeCents: over });
  });
  it('always needs approval when automatic sending is off', () => {
    const settings = { ...auto, automaticSending: false };
    expect(withCharges(fb108Charges(), { settings }).decision).toMatchObject({ action: 'DISPUTE', needsApproval: true });
  });
  it('compares fee names without caring about capitals, and finds a wrong fee', () => {
    const load = agreedLoad();
    load.agreement!.fees.push({ name: 'Unloading', amountCents: 5000 });
    expect(withCharges([...correctCharges(), charge('FEE', 'UNLOADING', 7500)], { load }).findings)
      .toMatchObject([{ type: 'FEE_WRONG', differenceCents: 2500 }]);
  });
  it('treats fuel as not agreed when it is included in the trip price', () => {
    const load = agreedLoad();
    load.agreement!.fuel = null;
    expect(withCharges(correctCharges(), { load }).findings).toMatchObject([{ type: 'FEE_NOT_AGREED', name: 'Fuel' }]);
  });
});

describe('question 7: proof of delivery', () => {
  const settings = { ...auto, automaticSending: false };
  it('asks for missing proof', () => {
    const load = { ...agreedLoad(), proof: null };
    expect(auditBill(makeInput({ load })).decision).toEqual({ action: 'ASK_FOR_PROOF', needsApproval: false });
    expect(auditBill(makeInput({ load, settings })).decision).toEqual({ action: 'ASK_FOR_PROOF', needsApproval: true });
  });
  it.each([
    { loadNumber: '9999', deliveredOn: '2026-12-24' },
    { loadNumber: '4821', deliveredOn: '2026-12-22' },
    { loadNumber: '4821', deliveredOn: 'unknown' },
  ])('refuses proof that does not match: %o', (proof) => {
    const result = auditBill(makeInput({ load: { ...agreedLoad(), proof } }));
    expect(result.decision.action).toBe('ASK_FOR_PROOF');
    expect(result.findings).toEqual([{ type: 'PROOF_DOES_NOT_MATCH', status: 'OPEN' }]);
  });
  it('reports an overcharge and missing proof together', () => {
    const result = withCharges(fb108Charges(), { load: { ...agreedLoad(), proof: null } });
    expect(result.decision.action).toBe('DISPUTE');
    expect(result.findings.map((finding) => finding.type)).toEqual(['FUEL_WRONG', 'FEE_NOT_AGREED', 'PROOF_MISSING']);
  });
});

describe('fuel', () => {
  const terms = { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 620 };
  const price = (priceMills: number) => ({ publishedAt: '2026-12-22T15:00:00Z', priceMills });
  it('matches the three amounts in section 5.4', () => {
    expect(calculateFuel(terms, price(4786)).amountCents).toBe(23622);
    expect(calculateFuel(terms, price(5015)).amountCents).toBe(25978);
    expect(findFuelCause(49476, terms, price(4786), null)).toBe('BASE_PRICE_NOT_SUBTRACTED');
  });
  it('names the cause when the rate was not rounded', () => {
    // 2,515 / 6 = 419.1667 mills. x 620 = $259.88 unrounded, $259.78 rounded.
    expect(findFuelCause(25988, terms, price(5015), null)).toBe('RATE_NOT_ROUNDED');
  });
  it('claims no cause when nothing or more than one mistake matches', () => {
    expect(findFuelCause(12345, terms, price(4786), price(5015))).toBeNull();
    // Here last week's price and the missing rounding both give $236.22.
    expect(findFuelCause(23622, terms, price(4786), price(4786))).toBeNull();
  });
  it('is zero when diesel is below the base price', () => {
    expect(calculateFuel(terms, price(2400)).amountCents).toBe(0);
  });
  it('waits when a newer price may be missing', () => {
    const diesel = makeInput().diesel;
    expect(auditBill(makeInput({ diesel: { ...diesel, completeUntil: '2026-12-23T13:59:59Z' } })).decision)
      .toEqual({ action: 'WAIT_FOR_DIESEL_PRICE' });
    expect(auditBill(makeInput({ diesel: { ...diesel, prices: [] } })).decision).toEqual({ action: 'WAIT_FOR_DIESEL_PRICE' });
  });
  it('uses the price published at the moment of pickup, not one minute later', () => {
    const at = (pickupAt: string) => auditBill(makeInput({ load: { ...agreedLoad(), pickupAt } })).expected?.fuelCents;
    expect(at('2026-12-22T15:00:00Z')).toBe(23622);
    expect(at('2026-12-22T14:59:00Z')).toBe(25978);
  });
});

describe('across thousands of bills', () => {
  it('clears a bill only when it matches and has proof, and never changes its input', () => {
    let seed = 7;
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const offsets = [0, 0, 0, 1, 50, 99, 100, 5000, 20001, -1, -99, -100, -9000];
    const seen = new Set<string>();
    for (let i = 0; i < 5000; i++) {
      const tripOff = offsets[random(offsets.length)]!;
      const fuelOff = offsets[random(offsets.length)]!;
      const fee = random(4) === 0 ? 7500 : 0;
      const hasProof = random(3) > 0;
      const input = makeInput({
        bill: makeBill([
          charge('TRIP', 'Trip price', 145000 + tripOff),
          charge('FUEL', 'Fuel surcharge', 23622 + fuelOff),
          ...(fee ? [charge('FEE', 'Unloading', fee)] : []),
        ]),
        load: hasProof ? agreedLoad() : { ...agreedLoad(), proof: null },
        settings: { limitCents: 20000, automaticSending: random(2) === 0 },
      });
      const before = structuredClone(input);
      const { decision } = auditBill(input);
      expect(input).toEqual(before);
      const difference = Math.abs(tripOff) + Math.abs(fuelOff) + fee;
      expect(decision.action === 'OK_TO_PAY').toBe(difference < 100 && hasProof);
      if (difference >= 100) expect(decision.action).toBe(tripOff < 0 || fuelOff < 0 ? 'ASK_PERSON' : 'DISPUTE');
      seen.add(decision.action);
    }
    expect([...seen].sort()).toEqual(['ASK_FOR_PROOF', 'ASK_PERSON', 'DISPUTE', 'OK_TO_PAY']);
  });
});
