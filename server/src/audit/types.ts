export type ChargeKind = 'TRIP' | 'FUEL' | 'FEE';

export interface Charge {
  kind: ChargeKind;
  /** Only used to tell fees apart, for example "Unloading". */
  name: string;
  amountCents: number;
  /** The exact words in the bill that this amount was copied from. */
  sourceText: string;
}

export interface Bill {
  id: string;
  billNumber: string;
  carrierId: string;
  loadNumber: string;
  charges: Charge[];
  totalCents: number;
  totalSourceText: string;
  /** All text in the document. Empty for a scan or photo. */
  documentText: string;
}

/** A bill for the same trucking company that was received earlier. */
export interface PreviousBill {
  id: string;
  billNumber: string;
  loadNumber: string;
  charges: Charge[];
  status: 'OPEN' | 'OK_TO_PAY' | 'REPLACED' | 'STOPPED';
}

export interface FuelTerms {
  basePriceMills: number;
  /** 6 miles per gallon is 60, so 6.5 can be stored exactly. */
  milesPerGallonTenths: number;
  miles: number;
}

export interface Agreement {
  tripPriceCents: number;
  /** null means fuel is already included in the trip price. */
  fuel: FuelTerms | null;
  fees: { name: string; amountCents: number }[];
}

export interface DeliveryProof {
  loadNumber: string;
  /** The day of delivery, as YYYY-MM-DD. */
  deliveredOn: string;
}

export interface Load {
  loadNumber: string;
  carrierId: string;
  /** Includes the local time zone, for example 2026-12-23T08:00:00-06:00. */
  pickupAt: string;
  agreement: Agreement | null;
  proof: DeliveryProof | null;
}

export interface DieselPrice {
  publishedAt: string;
  priceMills: number;
}

export interface DieselPrices {
  prices: DieselPrice[];
  /** The last time prices were fetched successfully. Later ones may be missing. */
  completeUntil: string;
}

export interface AuditSettings {
  limitCents: number;
  automaticSending: boolean;
}

export interface AuditInput {
  bill: Bill;
  load: Load | null;
  previousBills: PreviousBill[];
  diesel: DieselPrices;
  settings: AuditSettings;
}

export type FuelCause = 'PREVIOUS_WEEK_PRICE' | 'BASE_PRICE_NOT_SUBTRACTED' | 'RATE_NOT_ROUNDED';

export type ChargeFindingType = 'TRIP_PRICE_WRONG' | 'FUEL_WRONG' | 'FEE_WRONG' | 'FEE_NOT_AGREED';

export interface ChargeFinding {
  type: ChargeFindingType;
  name: string;
  agreedCents: number;
  billedCents: number;
  /** Billed minus agreed. Above zero means the bill is too high. */
  differenceCents: number;
  /** null when no single known mistake explains the amount. */
  cause: FuelCause | null;
  source: { billId: string; text: string };
  /** RECORDED means the difference is too small to dispute. */
  status: 'OPEN' | 'RECORDED';
}

export interface ProofFinding {
  type: 'PROOF_MISSING' | 'PROOF_DOES_NOT_MATCH';
  status: 'OPEN';
}

export type Finding = ChargeFinding | ProofFinding;

export interface FuelCalculation {
  priceMills: number;
  publishedAt: string;
  ratePerMileMills: number;
  miles: number;
  amountCents: number;
}

export interface ExpectedCharges {
  tripCents: number;
  fuelCents: number;
  fees: { name: string; amountCents: number }[];
  totalCents: number;
  /** null when fuel is included in the trip price. */
  fuelCalculation: FuelCalculation | null;
}

export type UnconfirmedReason =
  | 'NO_TEXT_IN_DOCUMENT'
  | 'NO_CHARGES'
  | 'INVALID_AMOUNT'
  | 'AMOUNT_NOT_IN_DOCUMENT'
  | 'REFERENCE_NOT_IN_DOCUMENT'
  | 'TOTAL_DOES_NOT_ADD_UP'
  | 'CHARGE_TYPE_UNCLEAR';

export type AskPersonReason =
  | UnconfirmedReason
  | 'DIFFERENT_TRUCKING_COMPANY'
  | 'UNCLEAR_REPEAT_BILL'
  | 'CHARGE_TOO_LOW'
  | 'WAITING_FEE'
  | 'NO_LOAD_NUMBER'
  | 'SEVERAL_LOADS'
  | 'BANK_DETAILS'
  | 'UNREADABLE_DOCUMENT'
  | 'READING_FAILED';

export type Decision =
  | { action: 'ASK_PERSON'; reason: AskPersonReason }
  | { action: 'ASK_SHIPPING_STAFF'; reason: 'LOAD_NOT_FOUND' | 'NO_AGREED_PRICE' }
  | { action: 'WAIT_FOR_DIESEL_PRICE' }
  | { action: 'LINK_TO_EXISTING'; billId: string }
  | { action: 'STOP_DUPLICATE'; duplicateOfBillId: string }
  | { action: 'WARN_ALREADY_CLEARED'; billId: string }
  | { action: 'DISPUTE'; needsApproval: boolean; overchargeCents: number }
  | { action: 'ASK_FOR_PROOF'; needsApproval: boolean }
  | { action: 'OK_TO_PAY' };

export interface AuditResult {
  decision: Decision;
  findings: Finding[];
  /** null when the audit stopped before the charges could be compared. */
  expected: ExpectedCharges | null;
  /** The earlier version this bill corrects, if any. */
  replacesBillId: string | null;
}
