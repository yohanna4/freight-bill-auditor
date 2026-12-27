import { describe, expect, it } from 'vitest';
import { parseLimit } from './parse-limit';

describe('the limit', () => {
  it('reads a limit', () => {
    expect(['200', '1,250.5', '$0', '10000', '10000.01', '-5', '1.234', '', '1e3'].map(parseLimit)).toEqual([20000, 125050, 0, 1000000, null, null, null, null, null]);
  });
});
