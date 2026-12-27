import { describe, expect, it } from 'vitest';
import { canMove, ISSUE_STATES } from './states.js';

describe('issue states', () => {
  it('refuses moves that skip a step', () => {
    expect(canMove('WAITING_FOR_REPLY', 'OK_TO_PAY')).toBe(false);
    expect(canMove('NEW', 'OK_TO_PAY')).toBe(false);
    expect(canMove('NEEDS_PERSON', 'OK_TO_PAY')).toBe(false);
    for (const state of ISSUE_STATES) expect(canMove('STOPPED', state) || canMove('OK_TO_PAY', state)).toBe(false);
  });
});
