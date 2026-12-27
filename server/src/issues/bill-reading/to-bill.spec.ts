import { describe, expect, it } from 'vitest';
import { mentionsBankChange } from './to-bill.js';

describe('changed bank details', () => {
  it.each([
    ['Our bank account has changed', true], ['Please use our new routing number', true], ['Updated payment instructions attached', true],
    ['Pay by bank transfer to account number 123', false], ['Payment terms: 30 days', false], ['A new driver delivered the load', false],
  ])('"%s" is about changed bank details: %s', (text, expected) => expect(mentionsBankChange(text)).toBe(expected));
});
