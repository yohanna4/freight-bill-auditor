import { describe, expect, it } from 'vitest';
import { parseMills } from './eia.client.js';

describe('prices from EIA', () => {
  it('reads diesel prices', () => expect(['4.786', '5.01', '5', '-1.000', 'null'].map(parseMills)).toEqual([4786, 5010, null, null, null]));
});
