import { formatCents } from '../audit/money.js';
import type { AskPersonReason, Decision, Finding } from '../audit/types.js';
import type { IssueState } from './states.js';

const REASONS: Record<AskPersonReason, string> = {
  NO_TEXT_IN_DOCUMENT: 'sent a scan or photo, which must be checked by hand',
  UNREADABLE_DOCUMENT: 'sent a document that could not be read, which must be checked by hand',
  NO_CHARGES: 'sent a bill with no charges on it',
  INVALID_AMOUNT: 'sent a bill with an amount that is unclear',
  AMOUNT_NOT_IN_DOCUMENT: 'sent a bill with an amount that could not be confirmed',
  REFERENCE_NOT_IN_DOCUMENT: 'sent a bill with a number that could not be confirmed',
  TOTAL_DOES_NOT_ADD_UP: 'sent a bill whose charges do not add up to the total',
  CHARGE_TYPE_UNCLEAR: 'sent a bill with a charge that is unclear',
  DIFFERENT_TRUCKING_COMPANY: 'billed a load that was booked with another company',
  UNCLEAR_REPEAT_BILL: 'sent another bill, and it is unclear what it replaces',
  CHARGE_TOO_LOW: 'charged less than agreed for at least one item',
  WAITING_FEE: 'charged for waiting time, which must be checked by hand',
  NO_LOAD_NUMBER: 'sent a bill with no load number, so it may not be for a delivery',
  BANK_DETAILS: 'sent a bill that says their bank details changed. Do not use new details without calling them',
  SEVERAL_LOADS: 'sent one bill for several loads',
  READING_FAILED: 'sent an email that could not be read automatically',
};

/** One plain sentence for the issue list. Code writes it, so the amounts are always right. */
export function describe(carrierName: string, decision: Decision, findings: Finding[]): string {
  switch (decision.action) {
    case 'ASK_PERSON': {
      const differences = findings.filter((finding) => 'differenceCents' in finding);
      const only = differences[0];
      if (decision.reason === 'CHARGE_TOO_LOW' && differences.length === 1 && only) {
        return `${carrierName} charged ${formatCents(-only.differenceCents)} too little`;
      }
      return `${carrierName} ${REASONS[decision.reason]}`;
    }
    case 'ASK_SHIPPING_STAFF':
      return decision.reason === 'LOAD_NOT_FOUND'
        ? `${carrierName} billed a load that is not in the records`
        : `${carrierName} billed a load with no agreed price`;
    case 'WAIT_FOR_DIESEL_PRICE':
      return `${carrierName}'s bill is waiting for the diesel price`;
    case 'LINK_TO_EXISTING':
      return `${carrierName} sent the same bill again`;
    case 'STOP_DUPLICATE':
      return `${carrierName} billed the same load twice`;
    case 'WARN_ALREADY_CLEARED':
      return `${carrierName} changed a bill that was already OK to pay`;
    case 'DISPUTE':
      return `${carrierName} charged ${formatCents(decision.overchargeCents)} too much`;
    case 'ASK_FOR_PROOF':
      return findings.some((finding) => finding.type === 'PROOF_DOES_NOT_MATCH')
        ? `${carrierName} sent proof of delivery that does not match the load`
        : `${carrierName} did not send proof of delivery`;
    case 'OK_TO_PAY':
      return `${carrierName}'s bill is correct`;
  }
}

const SHORT: Record<AskPersonReason, string> = {
  NO_TEXT_IN_DOCUMENT: 'Scan or photo',
  UNREADABLE_DOCUMENT: 'File not readable',
  NO_CHARGES: 'No charges',
  INVALID_AMOUNT: 'Unclear amount',
  AMOUNT_NOT_IN_DOCUMENT: 'Amount not confirmed',
  REFERENCE_NOT_IN_DOCUMENT: 'Number not confirmed',
  TOTAL_DOES_NOT_ADD_UP: 'Does not add up',
  CHARGE_TYPE_UNCLEAR: 'Unclear charge',
  DIFFERENT_TRUCKING_COMPANY: 'Another company’s load',
  UNCLEAR_REPEAT_BILL: 'Unclear second bill',
  CHARGE_TOO_LOW: 'Charged too little',
  WAITING_FEE: 'Waiting-time fee',
  NO_LOAD_NUMBER: 'No load number',
  BANK_DETAILS: 'New bank details',
  SEVERAL_LOADS: 'Several loads',
  READING_FAILED: 'Not readable',
};

export interface Label {
  text: string;
  /** RED: a mistake to dispute. AMBER: a person must decide. GREEN: money saved. GRAY: nothing wrong. */
  tone: 'RED' | 'AMBER' | 'GREEN' | 'GRAY';
}

/** The problem in two or three words, and one line that explains it, for the card of a bill. */
export function describeShort(decision: Decision | null, findings: Finding[]): Label & { reason: string } {
  const charges = findings.filter((finding) => 'differenceCents' in finding).filter(({ status }) => status === 'OPEN');
  const wrong = `Wrong amount: ${charges.map(({ name }) => name).join(', ')}`;
  switch (decision?.action) {
    case 'DISPUTE':
      return { text: `${formatCents(decision.overchargeCents)} too much`, tone: 'RED', reason: wrong };
    case 'ASK_FOR_PROOF':
      return findings.some(({ type }) => type === 'PROOF_DOES_NOT_MATCH')
        ? { text: 'Wrong proof of delivery', tone: 'RED', reason: 'It does not match this load' }
        : { text: 'No proof of delivery', tone: 'RED', reason: 'Nothing shows the load was delivered' };
    case 'ASK_PERSON': {
      const [only, second] = charges;
      if (decision.reason === 'CHARGE_TOO_LOW' && only) {
        return { text: second ? SHORT.CHARGE_TOO_LOW : `${formatCents(-only.differenceCents)} too little`, tone: 'AMBER', reason: wrong };
      }
      const reason = REASONS[decision.reason];
      return { text: SHORT[decision.reason], tone: 'AMBER', reason: `They ${reason}` };
    }
    case 'ASK_SHIPPING_STAFF':
      return decision.reason === 'LOAD_NOT_FOUND'
        ? { text: 'Load not in records', tone: 'AMBER', reason: 'Ask your shipping staff if they booked it' }
        : { text: 'No agreed price', tone: 'AMBER', reason: 'Ask your shipping staff for the price' };
    case 'WARN_ALREADY_CLEARED':
      return { text: 'Changed after OK to pay', tone: 'AMBER', reason: 'The earlier bill may already be paid' };
    case 'WAIT_FOR_DIESEL_PRICE':
      return { text: 'Waiting for diesel price', tone: 'GRAY', reason: 'The price for the pickup date is not out yet' };
    case 'STOP_DUPLICATE':
      return { text: 'Billed twice', tone: 'GRAY', reason: 'Second bill stopped' };
    case 'OK_TO_PAY':
      return { text: 'OK to pay', tone: 'GRAY', reason: charges.length < findings.length ? 'Tiny difference ignored' : 'Everything matches' };
    default:
      return { text: 'New bill', tone: 'GRAY', reason: 'Checking the bill' };
  }
}

export function stateFor(decision: Decision): IssueState {
  switch (decision.action) {
    case 'ASK_PERSON':
    case 'ASK_SHIPPING_STAFF':
    case 'WARN_ALREADY_CLEARED':
      return 'NEEDS_PERSON';
    case 'WAIT_FOR_DIESEL_PRICE':
      return 'CHECKING';
    case 'STOP_DUPLICATE':
      return 'STOPPED';
    case 'DISPUTE':
    case 'ASK_FOR_PROOF':
      return 'EMAIL_READY';
    case 'OK_TO_PAY':
      return 'OK_TO_PAY';
    case 'LINK_TO_EXISTING':
      throw new Error('A bill that was sent again belongs to the first issue');
  }
}
