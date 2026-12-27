import { describe, expect, it } from 'vitest';
import { parseRaw, TRUCKER } from '../../test/world.js';
import { buildMessage, KEY_HEADER, replySubject } from './mime.js';

describe('the message', () => {
  const base = { key: 'FB-101_r1_DISPUTE', to: TRUCKER, subject: 'Re: Bill', body: 'Hello\nthere – ok', inReplyTo: '<a@b>' };
  it('answers in the same conversation and carries its key', () => {
    const { headers, body } = parseRaw(buildMessage(base));
    expect(Object.fromEntries(headers)).toMatchObject({ To: TRUCKER, Subject: 'Re: Bill', 'In-Reply-To': '<a@b>', References: '<a@b>', [KEY_HEADER]: base.key });
    expect(body).toBe(base.body);
  });
  it('cannot be given extra headers', () => {
    const { headers } = parseRaw(buildMessage({ ...base, subject: 'Hi\r\nBcc: x@evil.com', inReplyTo: '<a@b>\r\nBcc: y@evil.com' }));
    expect([...headers.keys()]).not.toContain('Bcc');
    expect(headers.get('Subject')).toBe('Hi Bcc: x@evil.com');
    expect(headers.has('In-Reply-To')).toBe(false);
    expect(() => buildMessage({ ...base, to: 'a@b.com, c@d.com' })).toThrow();
    expect(() => buildMessage({ ...base, to: 'a@b.com\r\nBcc: c@d.com' })).toThrow();
  });
  it('encodes a subject with accents, and does not repeat Re:', () => {
    const { headers } = parseRaw(buildMessage({ ...base, subject: `Façture ${'é'.repeat(80)}` }));
    const decoded = headers.get('Subject')!.split(' ').map((word) => Buffer.from(word.slice(10, -2), 'base64').toString()).join('');
    expect(decoded).toBe(`Façture ${'é'.repeat(80)}`);
    expect([replySubject('Bill 1', '2'), replySubject('RE: Bill 1', '2'), replySubject('', '2')]).toEqual(['Re: Bill 1', 'RE: Bill 1', 'Bill for load 2']);
  });
});
