import { describe, expect, it } from 'vitest';
import { errorCode } from './jobs.service.js';

describe('saved error codes', () => {
  it('never saves an error message that could hold private text', () => {
    expect(errorCode(new Error('GMAIL_500'))).toBe('GMAIL_500');
    expect(errorCode(new Error('Bill from Bob for $5'))).toBe('UNEXPECTED_ERROR');
  });
});
