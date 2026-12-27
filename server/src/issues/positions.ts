import { formatCents } from '../audit/money.js';
import { feeKey } from '../audit/repeats.js';
import type { ChargeFinding, Finding } from '../audit/types.js';

/** What each side says about one problem. It stops counting when an amount changes, because the key changes too. */
export interface Position {
  key: string;
  name: string;
  billedCents: number;
  they: 'AGREE' | 'DISAGREE' | null;
  /** Their exact words. */
  quote: string;
  /** The reply it came from. */
  emailId: string;
  /** They sent a document to support it, and nobody has looked at it yet. */
  evidence: boolean;
  /** What a person here answered when asked if this was agreed. */
  staff: 'YES' | 'NO' | null;
}

export const isCharge = (finding: Finding): finding is ChargeFinding => 'differenceCents' in finding;

export const keyOf = (finding: Finding): string =>
  (isCharge(finding) ? [finding.type, feeKey(finding.name), finding.billedCents, finding.agreedCents].join('|') : finding.type);

export const openFindings = (findings: Finding[]) => findings.filter((finding) => finding.status === 'OPEN');

/** What Gemini is told about each open problem, so it can sort the reply. */
export const aboutFinding = (finding: Finding): string =>
  (isCharge(finding)
    ? `${finding.name.slice(0, 60)}: they billed ${formatCents(finding.billedCents)}, we say ${finding.agreedCents ? formatCents(finding.agreedCents) : 'it was not agreed'}`
    : 'Proof of delivery: we asked them to send it');

/** Newer answers replace older ones. What a person here answered is kept. */
export function mergePositions(before: Position[], fresh: Position[]): Position[] {
  const merged = new Map(before.map((position) => [position.key, position]));
  for (const position of fresh) merged.set(position.key, { ...position, staff: merged.get(position.key)?.staff ?? null });
  return [...merged.values()];
}

/** Fuel follows a formula, so "did you agree to this amount?" only makes sense for a price or a fee. */
const canAsk = (finding: Finding): finding is ChargeFinding =>
  isCharge(finding) && finding.type !== 'FUEL_WRONG' && !/^fuel$/i.test(finding.name);

/** Problems where they sent evidence that a person must look at. */
export function withEvidence(findings: Finding[], positions: Position[]) {
  return openFindings(findings).flatMap((finding) => {
    const position = positions.find(({ key }) => key === keyOf(finding));
    return position?.they === 'DISAGREE' && position.evidence && !position.staff ? [{ finding, position, askable: canAsk(finding) }] : [];
  });
}

/** The question for a person here: only they know what was agreed. */
export function pendingQuestion(findings: Finding[], positions: Position[]): { finding: ChargeFinding; position: Position } | null {
  for (const { finding, position } of withEvidence(findings, positions)) if (canAsk(finding)) return { finding, position };
  return null;
}
