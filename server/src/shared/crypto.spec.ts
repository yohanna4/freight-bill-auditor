import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt } from './crypto.js';

describe('saved sign-ins', () => {
  it('encrypts, and refuses a changed value or another key', () => {
    const key = randomBytes(32);
    const value = encrypt('secret', key);
    expect(value).not.toContain('secret');
    expect(decrypt(value, key)).toBe('secret');
    expect(() => decrypt(value, randomBytes(32))).toThrow();
    const [iv, tag, body] = value.split('.');
    expect(() => decrypt([iv, tag, `A${body!.slice(1) === '' ? 'A' : body!.slice(1)}x`].join('.'), key)).toThrow();
  });
});
