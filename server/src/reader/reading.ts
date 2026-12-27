/** What Gemini returns for one email. Every value is text copied from a document. */
export interface ReadCharge {
  kind: 'TRIP' | 'FUEL' | 'FEE';
  name: string;
  amount: string;
  sourceText: string;
}

export interface ReadDocument {
  /** 0 is the email itself, 1 is the first attachment, and so on. */
  document: number;
  type: 'BILL' | 'DELIVERY_PROOF' | 'OTHER';
  bill: {
    carrierName: string;
    billNumber: string;
    loadNumbers: string[];
    charges: ReadCharge[];
    total: string;
    totalSourceText: string;
  } | null;
  proof: { loadNumber: string; deliveredDate: string } | null;
}

export interface ReadReply {
  kind: 'ANSWER' | 'AUTOMATIC' | 'UNCLEAR';
  points: { key: string; answer: 'AGREES' | 'DISAGREES' | 'NOT_SAID'; quote: string }[];
}

export interface Reading {
  documents: ReadDocument[];
  /** Only for an email that answers one of ours. */
  reply?: ReadReply | null;
}

const text = { type: 'STRING' } as const;
const object = (properties: Record<string, unknown>, extra = {}) => ({
  type: 'OBJECT', properties, required: Object.keys(properties), ...extra,
});

/** Sent to Gemini, so it can only answer in this format. */
const DOCUMENTS = {
  documents: {
    type: 'ARRAY',
    items: object({
      document: { type: 'INTEGER' },
      type: { type: 'STRING', enum: ['BILL', 'DELIVERY_PROOF', 'OTHER'] },
      bill: object(
        {
          carrierName: text,
          billNumber: text,
          loadNumbers: { type: 'ARRAY', items: text },
          charges: {
            type: 'ARRAY',
            items: object({ kind: { type: 'STRING', enum: ['TRIP', 'FUEL', 'FEE'] }, name: text, amount: text, sourceText: text }),
          },
          total: text,
          totalSourceText: text,
        },
        { nullable: true },
      ),
      proof: object({ loadNumber: text, deliveredDate: text }, { nullable: true }),
    }),
  },
};
export const READING_SCHEMA = object(DOCUMENTS);
export const REPLY_SCHEMA = object({
  ...DOCUMENTS,
  reply: object({
    kind: { type: 'STRING', enum: ['ANSWER', 'AUTOMATIC', 'UNCLEAR'] },
    points: {
      type: 'ARRAY',
      items: object({ point: { type: 'INTEGER' }, answer: { type: 'STRING', enum: ['AGREES', 'DISAGREES', 'NOT_SAID'] }, quote: text }),
    },
  }),
});

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isText = (value: unknown): value is string => typeof value === 'string';

function isCharge(value: unknown): value is ReadCharge {
  return isObject(value) && ['TRIP', 'FUEL', 'FEE'].includes(value.kind as string)
    && isText(value.name) && isText(value.amount) && isText(value.sourceText);
}

function isBill(value: unknown): value is NonNullable<ReadDocument['bill']> {
  return isObject(value) && isText(value.carrierName) && isText(value.billNumber) && isText(value.total) && isText(value.totalSourceText)
    && Array.isArray(value.loadNumbers) && value.loadNumbers.every(isText)
    && Array.isArray(value.charges) && value.charges.every(isCharge);
}

const isProof = (value: unknown): value is NonNullable<ReadDocument['proof']> =>
  isObject(value) && isText(value.loadNumber) && isText(value.deliveredDate);

function parseReply(value: unknown, keys: string[]): ReadReply | null {
  if (!isObject(value) || !Array.isArray(value.points)) return null;
  const { kind } = value;
  if (kind !== 'ANSWER' && kind !== 'AUTOMATIC' && kind !== 'UNCLEAR') return null;
  const points: ReadReply['points'] = [];
  for (const item of value.points) {
    if (!isObject(item) || typeof item.point !== 'number' || !isText(item.quote)) return null;
    const key = keys[item.point];
    const { answer } = item;
    if (key === undefined || points.some((point) => point.key === key)) return null;
    if (answer !== 'AGREES' && answer !== 'DISAGREES' && answer !== 'NOT_SAID') return null;
    points.push({ key, answer, quote: item.quote });
  }
  return { kind, points };
}

/** Returns null when the answer does not have the exact shape, or names a document that was not sent. */
export function parseReading(json: string, documentCount: number, pointKeys: string[] | null = null): Reading | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isObject(value) || !Array.isArray(value.documents)) return null;
  const documents: ReadDocument[] = [];
  for (const item of value.documents) {
    if (!isObject(item)) return null;
    const { document, type } = item;
    if (typeof document !== 'number' || !Number.isInteger(document) || document < 0 || document >= documentCount) return null;
    if (type === 'BILL' && isBill(item.bill)) documents.push({ document, type, bill: item.bill, proof: null });
    else if (type === 'DELIVERY_PROOF' && isProof(item.proof)) documents.push({ document, type, bill: null, proof: item.proof });
    else if (type === 'OTHER' && !documents.some((earlier) => earlier.document === document)) documents.push({ document, type, bill: null, proof: null });
    else return null;
  }
  if (!pointKeys) return { documents };
  const reply = parseReply(value.reply, pointKeys);
  return reply ? { documents, reply } : null;
}
