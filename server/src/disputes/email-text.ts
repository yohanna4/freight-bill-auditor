import { formatCents } from '../audit/money.js';
import type { Finding, FuelCause } from '../audit/types.js';
import { isCharge, keyOf, openFindings, type Position } from '../issues/positions.js';
import type { BillRecord, IssueRecord, OutgoingKind } from '../store/records.js';

/**
 * Gemini writes the sentences around the facts, with placeholders such as {{agreed_total}}.
 * Code fills in every fact, and refuses a text that contains any other number.
 */
export interface EmailPlan {
  kind: OutgoingKind;
  values: Record<string, string>;
  /** Must appear exactly once. The other values may be left out. */
  required: string[];
  totalCents: number | null;
  /** True when a first email about this bill was already sent. */
  again: boolean;
}

const oneLine = (text: string, longest: number) => text.replace(/[\p{C}\p{Z}]+/gu, ' ').trim().slice(0, longest);
const mills = (value: number) => `$${(value / 1000).toFixed(3)}`;

const CAUSES: Record<FuelCause, string> = {
  PREVIOUS_WEEK_PRICE: 'The billed amount matches the previous week\'s diesel price.',
  BASE_PRICE_NOT_SUBTRACTED: 'The billed amount matches a calculation without subtracting the agreed base price.',
  RATE_NOT_ROUNDED: 'The billed amount matches a calculation without rounding the price per mile.',
};

function problem(finding: Finding, issue: IssueRecord, load: string, again: boolean, position?: Position): string {
  if (!isCharge(finding)) {
    return finding.type === 'PROOF_MISSING'
      ? `Proof of delivery: we have not received it for load ${load}. Please send it.`
      : `Proof of delivery: the one we received does not match load ${load}. Please send the right one.`;
  }
  const billed = formatCents(finding.billedCents);
  const agreed = formatCents(finding.agreedCents);
  const size = `${formatCents(Math.abs(finding.differenceCents))} too ${finding.differenceCents > 0 ? 'much' : 'little'}`;
  const name = oneLine(finding.name, 60);
  if (position?.they === 'AGREE') return `${name}: you agreed to correct this from ${billed} to ${agreed}.`;
  const checked = position?.staff === 'NO' ? ' We checked with our staff, and they did not agree to it.' : '';
  if (finding.type === 'FEE_NOT_AGREED') return `${name}: you billed ${billed}.${checked || ' We have no record of agreeing to this charge.'}`;
  const line = `${name}: you billed ${billed}. The agreed amount is ${agreed}, so this is ${size}.${checked}`;
  const fuel = issue.expected?.fuelCalculation;
  if (finding.type !== 'FUEL_WRONG' || !fuel) return line;
  const source = again ? ' This is the weekly US average from the Energy Information Administration.' : '';
  const how = ` Diesel was ${mills(fuel.priceMills)} a gallon at pickup, which makes ${mills(fuel.ratePerMileMills)} a mile for ${fuel.miles} miles.${source}`;
  return line + how + (finding.cause ? ` ${CAUSES[finding.cause]}` : '');
}

export type EmailKind = Exclude<OutgoingKind, 'REMINDER'>;

/** The kind of email follows from the open problems and what they said about them. */
export function kindOf(issue: IssueRecord): EmailKind {
  if (issue.note === 'MORE_TIME') return 'MORE_TIME';
  const open = openFindings(issue.findings);
  const agreed = (finding: Finding) => issue.positions?.some((position) => position.key === keyOf(finding) && position.they === 'AGREE');
  if (!open.some(isCharge)) return 'PROOF';
  return open.every(agreed) ? 'CORRECTION' : 'DISPUTE';
}

export function planEmail(issue: IssueRecord, bill: BillRecord, companyName: string, kind: OutgoingKind, again: boolean): EmailPlan {
  const load = oneLine(bill.loadNumber, 40);
  const positions = issue.positions ?? [];
  const values: Record<string, string> = {
    company: companyName,
    carrier: issue.carrierName,
    load,
    bill_number: oneLine(bill.billNumber, 40) || 'without a number',
  };
  if (kind === 'MORE_TIME') return { kind, values, required: ['load', 'bill_number'], totalCents: null, again };

  const open = openFindings(issue.findings);
  if (open.length === 0 || !issue.expected) throw new Error('NOTHING_TO_ASK');
  const lines = [
    ...open.map((finding) => problem(finding, issue, load, again, positions.find(({ key }) => key === keyOf(finding)))),
    ...positions.filter(({ staff }) => staff === 'YES').map((item) => `${oneLine(item.name, 60)}: we confirmed your charge of ${formatCents(item.billedCents)}.`),
  ];
  values.problems = lines.map((line) => `- ${line}`).join('\n');
  const required = ['load', 'bill_number', 'problems'];
  if (!open.some(isCharge)) return { kind, values, required, totalCents: null, again };
  const { totalCents } = issue.expected;
  values.billed_total = formatCents(bill.totalCents);
  values.agreed_total = formatCents(totalCents);
  return { kind, values, required: [...required, 'agreed_total'], totalCents, again };
}

/** Used when Gemini is busy or writes something that is not allowed, so an email never has to wait for it. */
export function standardTemplate({ kind, again, values }: EmailPlan): string {
  const about = 'your bill {{bill_number}} for load {{load}}';
  const letter = (...parts: string[]) => ['Hello {{carrier}},', ...parts, 'Thank you,\n{{company}}'].join('\n\n');
  const start = again ? 'We are writing again about' : 'We checked';
  switch (kind) {
    case 'DISPUTE':
      return letter(`${start} ${about} and found the following:`, '{{problems}}', 'The total should be {{agreed_total}}. Please send us a corrected bill. If you see it differently, please reply with the details.');
    case 'PROOF':
      return letter(`${start} ${about}. Before we can finish checking it, we need this:`, '{{problems}}');
    case 'CORRECTION':
      return letter(`Thank you for your reply about ${about}. This is where we are:`, '{{problems}}', 'Please send us a corrected bill with the total {{agreed_total}}.');
    case 'REMINDER':
      return letter(`This is a friendly reminder about ${about}. We are still waiting for this:`, '{{problems}}',
        values.agreed_total ? 'The total should be {{agreed_total}}. Please send us a corrected bill, or reply if you have a question.' : 'Please reply if you have a question.');
    case 'MORE_TIME':
      return letter(`We are still checking ${about} and need a little more time. We will write to you as soon as we are done.`);
  }
}

const PLACEHOLDER = /\{\{([a-z_]+)\}\}/g;
const NUMBER_WORDS =
  /\b(?:zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|dozen|half|quarter|double|triple|percent|dollars?|cents?)\b/i;
/** Promises and threats that only a person may make. */
const NOT_ALLOWED =
  /\b(?:bank|account|refund|discount|credit|penalt(?:y|ies)|legal|lawyers?|lawsuit|court|fraud(?:ulent)?|guarantee|(?:will|shall|can) (?:pay|accept|approve)|we (?:accept|approve)|has been (?:paid|approved)|deadline)\b/i;

/** True when a text from Gemini only contains what it is allowed to. */
export function isAllowed(template: string, { values, required }: EmailPlan): boolean {
  if (template.length < 40 || template.length > 1500) return false;
  const used = [...template.matchAll(PLACEHOLDER)].map((match) => match[1]!);
  if (used.some((name) => !Object.hasOwn(values, name))) return false;
  if (required.some((name) => used.filter((other) => other === name).length !== 1)) return false;
  if (!/^\{\{problems\}\}$/m.test(template)) return false;
  const words = template.replace(PLACEHOLDER, ' ');
  if (/[\p{N}\p{Sc}%@<>{}[\]*#|\\]|https?:|www\.|[^\P{C}\n]/iu.test(words)) return false;
  return !NUMBER_WORDS.test(words) && !NOT_ALLOWED.test(words);
}

/** The values are added in one pass, so a value that looks like a placeholder stays as it is. */
export const fill = (template: string, { values }: EmailPlan) =>
  template.replace(PLACEHOLDER, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error('UNKNOWN_PLACEHOLDER');
    return value;
  }).trim();
