import { describe, expect, it } from 'vitest';
import { parsePrintedDate } from './dates.js';

describe('printed dates', () => {
  it.each([
    ['December 24, 2026', '2026-12-24'], ['Dec 4, 2026', '2026-12-04'], ['12/24/2026', '2026-12-24'], ['2026-12-24', '2026-12-24'],
    ['24 Dec 2026', '2026-12-24'], ['02/30/2026', null], ['24/12/2026', null], ['yesterday', null], ['12/24/26', null],
  ])('reads the date %s', (printed, date) => expect(parsePrintedDate(printed)).toBe(date));
});
