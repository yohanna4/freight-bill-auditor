import { describe, expect, it } from 'vitest';
import { parseReading } from './reading.js';

describe('the answer from Gemini', () => {
  const other = { document: 0, type: 'OTHER', bill: null, proof: null };
  it.each<[string, unknown]>([
    ['not JSON', 'x{'], ['a missing list', {}], ['a document that was not sent', { documents: [{ ...other, document: 3 }] }],
    ['one document twice', { documents: [other, other] }], ['a bill without details', { documents: [{ ...other, type: 'BILL' }] }],
    ['an amount that is not text', { documents: [{ ...other, type: 'DELIVERY_PROOF', proof: { loadNumber: 5, deliveredDate: '' } }] }],
  ])('refuses %s', (_, value) => expect(parseReading(typeof value === 'string' ? value : JSON.stringify(value), 2)).toBeNull());
  it('refuses an answer from Gemini in the wrong shape', () => {
    const json = (reply: unknown) => JSON.stringify({ documents: [], reply });
    const point = { point: 0, answer: 'AGREES', quote: 'x' };
    expect(parseReading(json({ kind: 'ANSWER', points: [point] }), 1, ['a'])?.reply).toEqual({ kind: 'ANSWER', points: [{ key: 'a', answer: 'AGREES', quote: 'x' }] });
    for (const bad of [null, { kind: 'PAY', points: [] }, { kind: 'ANSWER' }, { kind: 'ANSWER', points: [{ ...point, point: 1 }] }, { kind: 'ANSWER', points: [point, point] }, { kind: 'ANSWER', points: [{ ...point, answer: 'OK' }] }]) {
      expect(parseReading(json(bad), 1, ['a'])).toBeNull();
    }
  });
});
