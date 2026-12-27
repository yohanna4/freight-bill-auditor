import { findUnconfirmed } from './confirm.js';
import { calculateFuel, findFuelCause, pricesAtPickup } from './fuel.js';
import { classifyRepeat, feeKey, normaliseName } from './repeats.js';
import type {
  Agreement,
  AuditInput,
  AuditResult,
  Bill,
  Charge,
  ChargeFinding,
  ChargeFindingType,
  Decision,
  DieselPrice,
  ExpectedCharges,
  FuelCause,
  Load,
  ProofFinding,
} from './types.js';

/** Differences that add up to less than this are recorded, not disputed. */
export const SMALLEST_DISPUTE_CENTS = 100;

/** A fee for a driver who had to wait. It can be allowed while its amount is wrong, so it needs the arrival times (section 14.1). */
const WAITING_FEE = /\b(?:waiting|wait|detention|layover|demurrage|stand-?by)\b/i;

/**
 * Checks one bill and decides what happens next, by asking the seven questions
 * in section 4 of the design in order. It only uses the data it is given, so the
 * same input always gives the same answer.
 */
export function auditBill(input: AuditInput): AuditResult {
  const { bill, load, settings } = input;
  const stop = (decision: Decision): AuditResult => ({ decision, findings: [], expected: null, replacesBillId: null });

  // 1. Can every number be read and confirmed?
  const unconfirmed = findUnconfirmed(bill);
  if (unconfirmed) return stop({ action: 'ASK_PERSON', reason: unconfirmed });

  // 2. Is there an agreed price for this load?
  if (!load || normaliseName(load.loadNumber) !== normaliseName(bill.loadNumber)) {
    return stop({ action: 'ASK_SHIPPING_STAFF', reason: 'LOAD_NOT_FOUND' });
  }
  if (load.carrierId !== bill.carrierId) return stop({ action: 'ASK_PERSON', reason: 'DIFFERENT_TRUCKING_COMPANY' });
  if (!load.agreement) return stop({ action: 'ASK_SHIPPING_STAFF', reason: 'NO_AGREED_PRICE' });

  // 3. Was this load already billed?
  const repeat = classifyRepeat(bill, input.previousBills);
  switch (repeat.kind) {
    case 'SAME_BILL':
      return stop({ action: 'LINK_TO_EXISTING', billId: repeat.billId });
    case 'DUPLICATE':
      return stop({ action: 'STOP_DUPLICATE', duplicateOfBillId: repeat.billId });
    case 'CHANGED_AFTER_CLEARED':
      return stop({ action: 'WARN_ALREADY_CLEARED', billId: repeat.billId });
    case 'UNCLEAR':
      return stop({ action: 'ASK_PERSON', reason: 'UNCLEAR_REPEAT_BILL' });
    case 'CORRECTED':
    case 'FIRST_BILL':
      break;
  }
  const replacesBillId = repeat.kind === 'CORRECTED' ? repeat.billId : null;

  const prices = load.agreement.fuel ? pricesAtPickup(input.diesel, load.pickupAt) : null;
  if (load.agreement.fuel && !prices) return { ...stop({ action: 'WAIT_FOR_DIESEL_PRICE' }), replacesBillId };

  const expected = expectedCharges(load.agreement, prices?.current ?? null);
  const explainFuel = (billedCents: number) =>
    load.agreement?.fuel && prices
      ? findFuelCause(billedCents, load.agreement.fuel, prices.current, prices.previous)
      : null;
  const charges = compareCharges(bill, load.agreement, expected, explainFuel);

  // Too high and too low are added up as sizes, so they never cancel out.
  const totalDifference = charges.reduce((sum, finding) => sum + Math.abs(finding.differenceCents), 0);
  const worthRaising = totalDifference >= SMALLEST_DISPUTE_CENTS;
  if (!worthRaising) for (const finding of charges) finding.status = 'RECORDED';

  const proof = checkProof(load);
  const result = (decision: Decision): AuditResult => ({
    decision,
    findings: proof ? [...charges, proof] : charges,
    expected,
    replacesBillId,
  });

  if (worthRaising) {
    // 4. Is any charge lower than agreed?
    if (charges.some((finding) => finding.differenceCents < 0)) {
      return result({ action: 'ASK_PERSON', reason: 'CHARGE_TOO_LOW' });
    }
    if (charges.some((finding) => finding.type.startsWith('FEE_') && WAITING_FEE.test(finding.name))) {
      return result({ action: 'ASK_PERSON', reason: 'WAITING_FEE' });
    }
    // 5 and 6. A charge is too high or not agreed. Does a person need to approve the dispute?
    const needsApproval = !settings.automaticSending || totalDifference > settings.limitCents;
    return result({ action: 'DISPUTE', needsApproval, overchargeCents: totalDifference });
  }

  // 7. Is there proof of delivery that matches the load?
  if (proof) return result({ action: 'ASK_FOR_PROOF', needsApproval: !settings.automaticSending });
  return result({ action: 'OK_TO_PAY' });
}

function expectedCharges(agreement: Agreement, price: DieselPrice | null): ExpectedCharges {
  const fuelCalculation = agreement.fuel && price ? calculateFuel(agreement.fuel, price) : null;
  const fuelCents = fuelCalculation?.amountCents ?? 0;
  const feesCents = agreement.fees.reduce((sum, fee) => sum + fee.amountCents, 0);
  return {
    tripCents: agreement.tripPriceCents,
    fuelCents,
    fees: agreement.fees,
    totalCents: agreement.tripPriceCents + fuelCents + feesCents,
    fuelCalculation,
  };
}

function compareCharges(
  bill: Bill,
  agreement: Agreement,
  expected: ExpectedCharges,
  explainFuel: (billedCents: number) => FuelCause | null,
): ChargeFinding[] {
  const findings: ChargeFinding[] = [];

  // Lines of the same kind are added together, so a charge listed twice is caught.
  const compare = (type: ChargeFindingType, name: string, agreedCents: number, lines: Charge[]) => {
    const billedCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
    if (billedCents === agreedCents) return;
    findings.push({
      type,
      name,
      agreedCents,
      billedCents,
      differenceCents: billedCents - agreedCents,
      cause: type === 'FUEL_WRONG' ? explainFuel(billedCents) : null,
      source: { billId: bill.id, text: lines.map((line) => line.sourceText).join('\n') },
      status: 'OPEN',
    });
  };
  const linesOf = (kind: Charge['kind']) => bill.charges.filter((charge) => charge.kind === kind);

  compare('TRIP_PRICE_WRONG', 'Trip price', expected.tripCents, linesOf('TRIP'));
  compare(agreement.fuel ? 'FUEL_WRONG' : 'FEE_NOT_AGREED', 'Fuel', expected.fuelCents, linesOf('FUEL'));

  const agreedFees = totalsByName(agreement.fees);
  const billedFees = Map.groupBy(linesOf('FEE'), (charge) => feeKey(charge.name));
  for (const [key, fee] of agreedFees) compare('FEE_WRONG', fee.name, fee.amountCents, billedFees.get(key) ?? []);
  for (const [key, lines] of billedFees) {
    if (!agreedFees.has(key)) compare('FEE_NOT_AGREED', lines[0]?.name ?? key, 0, lines);
  }
  return findings;
}

function totalsByName(fees: Agreement['fees']): Map<string, { name: string; amountCents: number }> {
  const totals = new Map<string, { name: string; amountCents: number }>();
  for (const fee of fees) {
    const key = feeKey(fee.name);
    const existing = totals.get(key);
    totals.set(key, { name: existing?.name ?? fee.name, amountCents: (existing?.amountCents ?? 0) + fee.amountCents });
  }
  return totals;
}

function checkProof(load: Load): ProofFinding | null {
  if (!load.proof) return { type: 'PROOF_MISSING', status: 'OPEN' };
  const sameLoad = normaliseName(load.proof.loadNumber) === normaliseName(load.loadNumber);
  const { deliveredOn } = load.proof;
  // Days are compared as printed, so a delivery on the day of pickup is accepted.
  const afterPickup = /^\d{4}-\d{2}-\d{2}$/.test(deliveredOn) && deliveredOn >= load.pickupAt.slice(0, 10);
  return sameLoad && afterPickup ? null : { type: 'PROOF_DOES_NOT_MATCH', status: 'OPEN' };
}
