import { squash } from '../audit/confirm.js';
import type { Reading, ReadReply } from '../reader/reading.js';
import { readableDocuments } from '../issues/bill-reading/to-bill.js';
import type { EmailRecord } from '../store/records.js';
import { keyOf, isCharge, type Position } from '../issues/positions.js';
import type { Finding } from '../audit/types.js';

const documentsOf = (email: EmailRecord, type: 'BILL' | 'DELIVERY_PROOF' | 'OTHER') =>
  (email.reading?.documents ?? []).filter((item) => item.type === type);

/** Any attached document that is not a bill or a proof of delivery, such as a receipt. A person opens it. */
export function evidenceFiles(email: EmailRecord): { filename: string; text: string | null }[] {
  const other = new Set(documentsOf(email, 'OTHER').map((item) => item.document));
  let document = 0;
  return email.attachments.filter(({ text }) => {
    if (text === null) return true;
    document += 1;
    return other.has(document);
  });
}

/** What each attached file is, so a person sees "bill" and not only a file name. null when the agent could not tell. */
export function fileKinds(email: EmailRecord): ('BILL' | 'PROOF' | null)[] {
  const [bills, proofs] = (['BILL', 'DELIVERY_PROOF'] as const).map((type) => new Set(documentsOf(email, type).map((item) => item.document)));
  let document = 0;
  return email.attachments.map(({ text }) => {
    if (text === null) return null;
    document += 1;
    return bills!.has(document) ? 'BILL' : proofs!.has(document) ? 'PROOF' : null;
  });
}

/** One reply can be about several bills, and two bills can have the same problem. */
export const pointKey = (issueId: string, finding: Finding) => `${issueId}|${keyOf(finding)}`;

/**
 * Turns Gemini's answer into positions. Each one needs a sentence that really is
 * in the reply. Without it, the reply counts as unclear and a person reads it.
 */
export function toPositions(email: EmailRecord, issueId: string, findings: Finding[]): Position[] {
  const reply: ReadReply | null = email.reading?.reply ?? null;
  if (!reply || reply.kind !== 'ANSWER') return [];
  const written = squash(readableDocuments(email).map((item) => item.text).join('\n'));
  const evidence = evidenceFiles(email).length > 0;
  return reply.points.flatMap(({ key: point, answer, quote }) => {
    const finding = findings.find((item) => item.status === 'OPEN' && pointKey(issueId, item) === point);
    const said = squash(quote);
    if (!finding || answer === 'NOT_SAID' || said.length < 2 || !written.includes(said)) return [];
    const key = keyOf(finding);
    const disagrees = answer === 'DISAGREES';
    return [{
      key, name: isCharge(finding) ? finding.name : 'Proof of delivery', billedCents: isCharge(finding) ? finding.billedCents : 0,
      they: disagrees ? 'DISAGREE' as const : 'AGREE' as const, quote: quote.trim().slice(0, 500), emailId: email.id,
      evidence: disagrees && evidence, staff: null,
    }];
  });
}

export const isAutomaticReply = (reading: Reading | null) =>
  reading?.reply?.kind === 'AUTOMATIC' && reading.documents.every((item) => item.type === 'OTHER');
