import { describe, expect, it } from 'vitest';
import type { IssueSummary } from '../api/types';
import { ago, money, nextStep } from './format';

describe('formats', () => {
  it('writes money and times', () => {
    expect([money(178478), money(-9000), money(5)]).toEqual(['$1,784.78', '$90.00', '$0.05']);
    const now = Date.parse('2026-12-26T12:00:00Z');
    expect([ago('2026-12-26T11:59:40Z', now), ago('2026-12-26T11:59:00Z', now), ago('2026-12-26T09:00:00Z', now)]).toEqual(['just now', '1 minute ago', '3 hours ago']);
  });
});

describe('what comes next', () => {
  it('gives the reminder date, or how long it has waited', () => {
    const step: IssueSummary = { id: 'FB-104', group: 'AGENT', title: 'Too much', carrierName: 'A', label: { text: 'New bill', tone: 'GRAY' }, about: '', next: 'Email sent', loadNumber: '4809', savedCents: 0, updatedAt: '2026-12-26T09:00:00Z', nextAction: null, daysWaiting: 0, steps: [], task: null };
    expect(nextStep({ ...step, nextAction: { kind: 'REMINDER', at: '2026-12-29T18:00:00Z' } })).toBe('Email sent. Reminder on Tue, Dec 29 if they don’t reply');
    expect(nextStep({ ...step, daysWaiting: 1 })).toBe('Email sent. Waiting for you for 1 working day');
    expect(nextStep(step)).toBe('Email sent');
  });
});
