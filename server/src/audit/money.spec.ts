import { describe, expect, it } from 'vitest';
import { amountsIn, divideRounded, formatCents, parseCents } from './money.js';

describe('money', () => {
  it.each([['1,686.22', 168622], ['75', 7500], ['0.05', 5], ['1450.00', 145000]])('reads %s', (text, cents) => {
    expect(parseCents(text)).toBe(cents);
  });
  it.each(['1,45.00', '0.381', '1.234,56', '', 'abc', '-5.00'])('refuses "%s"', (text) => {
    expect(parseCents(text)).toBeNull();
  });
  it('rounds halves up', () => {
    expect([divideRounded(4, 10), divideRounded(5, 10), divideRounded(15, 10)]).toEqual([0, 1, 2]);
  });
  it('writes amounts', () => {
    expect([formatCents(168622), formatCents(5), formatCents(-7500)]).toEqual(['$1,686.22', '$0.05', '-$75.00']);
  });
  it.each<[string, number[]]>([
    ['Fuel surcharge 259.78', [25978]],
    ['Fuel - $259.78', [25978]],
    ['Fuel - 259.78', [25978]],
    ['Fuel: $ 259.78', [25978]],
    ['620 miles x 0.419 = $259.78', [25978]],
    ['Credit -75.00', []],
    ['Credit -$75.00', []],
    ['Credit $-75.00', []],
    ['Credit (75.00)', []],
    ['Load 4821', []],
    ['Total $1,784.78, due now', [178478]],
  ])('finds amounts in "%s"', (text, expected) => {
    expect(amountsIn(text)).toEqual(expected);
  });
});
