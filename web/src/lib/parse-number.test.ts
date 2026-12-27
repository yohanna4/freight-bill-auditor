import { expect, it } from 'vitest';
import { parseNumber, withOffset } from './parse-number';

it('reads numbers without rounding them', () => {
  expect([parseNumber('1,450.50', 2), parseNumber('$600', 2), parseNumber('2.5', 3), parseNumber('6.5', 1), parseNumber('620', 0)]).toEqual([145050, 60000, 2500, 65, 620]);
  for (const bad of ['', 'abc', '-5', '1.234', '1,45', '1.2.3']) expect(parseNumber(bad, 2)).toBeNull();
});
it('keeps the day of pickup, whatever the time zone', () => {
  const at = withOffset('2026-12-23T23:30')!;
  expect(at).toMatch(/^2026-12-23T23:30:00[+-]\d{2}:\d{2}$/);
  expect(Date.parse(at)).toBe(new Date('2026-12-23T23:30').getTime());
  expect(withOffset('')).toBeNull();
});
