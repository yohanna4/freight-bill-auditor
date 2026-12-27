import { describe, expect, it } from 'vitest';
import { bodyText, senderAddress, senderVerified } from './message.js';

describe('sender checks', () => {
  const message = (from: string, ...results: string[]) => ({
    id: '1', threadId: '1', internalDate: '0',
    payload: { headers: [{ name: 'From', value: from }, ...results.map((value) => ({ name: 'Authentication-Results', value }))] },
  });
  const good = 'mx.google.com; dkim=pass header.i=@truck.com; dmarc=pass (p=REJECT) header.from=truck.com';
  it('accepts a verified sender', () => expect(senderVerified(message('A <a@truck.com>', good))).toBe(true));
  it.each<[string, string[]]>([
    ['no result', []],
    ['a failed check', ['mx.google.com; dmarc=fail header.from=truck.com']],
    ['another server', ['evil.example; dmarc=pass header.from=truck.com']],
    ['a good result for another domain', ['mx.google.com; dmarc=pass header.from=evil.example']],
    ['a fake result below the real one', ['mx.google.com; dmarc=fail header.from=truck.com', good]],
    ['a pass hidden in a comment', ['mx.google.com; dmarc=fail (; dmarc=pass header.from=truck.com ;) header.from=truck.com']],
    ['a pass hidden in quotes', ['mx.google.com; spf=fail smtp.mailfrom="; dmarc=pass header.from=truck.com"']],
  ])('refuses %s', (_, results) => expect(senderVerified(message('A <a@truck.com>', ...results))).toBe(false));
  it.each([
    ['Bluebird <Bills@Truck.com>', 'bills@truck.com'], ['bills@truck.com', 'bills@truck.com'],
    ['"a@good.com" <b@evil.com>', 'b@evil.com'], ['a@good.com, b@evil.com', ''], ['A <a@good.com> <b@evil.com>', ''],
  ])('reads the address in %s', (from, address) => expect(senderAddress(message(from))).toBe(address));
  it('reads an email that has only HTML', () => {
    const data = Buffer.from('<style>p{}</style><p>Total&nbsp;$5.00</p><p>Thanks</p>').toString('base64url');
    expect(bodyText({ ...message('a@b.c'), payload: { mimeType: 'text/html', body: { data } } })).toBe('Total $5.00\nThanks');
  });
});
