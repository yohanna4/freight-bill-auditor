import { describe, expect, it } from 'vitest';
import { newText } from './new-text.js';

describe('the new words in a reply', () => {
  it('leaves out our own quoted email', () => {
    expect(newText('We agree.\n\nOn Sat, Dec 26, 2026 at 5:35 PM Miller <agent@example.com>\nwrote:\n> Fuel: you billed $259.78\n> Thanks')).toBe('We agree.');
    expect(newText('We agree.\n-----Original Message-----\nFrom: x\nFuel $1')).toBe('We agree.');
    expect(newText('We agree.\n\nFrom: Miller\nSent: Saturday\nFuel $1')).toBe('We agree.');
    expect(newText('On Monday, X wrote:\n> Fuel?\nYes, fixed.')).toBe('Yes, fixed.');
    expect(newText('From: Chicago to Dallas\nwe drove')).toBe('From: Chicago to Dallas\nwe drove');
  });
});
