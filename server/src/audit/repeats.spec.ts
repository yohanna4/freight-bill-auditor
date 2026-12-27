import { describe, expect, it } from 'vitest';
import { feeKey } from './repeats.js';

describe('fee names', () => {
  it('matches a fee name printed with dots, as Gemini really returned it', () => {
    expect(feeKey('UNLOADING FEE................ ')).toBe(feeKey('Unloading'));
  });
});
