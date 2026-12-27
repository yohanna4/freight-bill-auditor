import { describe, expect, it } from 'vitest';
import { fill, isAllowed, standardTemplate, type EmailPlan } from './email-text.js';

describe('what Gemini may write', () => {
  const plan: EmailPlan = {
    kind: 'DISPUTE', again: false, totalCents: 300, required: ['load', 'bill_number', 'problems', 'agreed_total'],
    values: { carrier: 'A', company: 'B', load: '1', bill_number: '2', problems: '- x', agreed_total: '$3.00', billed_total: '$4.00' },
  };
  const good = 'Hello {{carrier}},\n\nAbout bill {{bill_number}} for load {{load}}:\n\n{{problems}}\n\nPlease correct it to {{agreed_total}}.\n\n{{company}}';
  it('accepts a good text and the standard texts', () => {
    expect(isAllowed(good, plan)).toBe(true);
    for (const again of [true, false]) expect(isAllowed(standardTemplate({ ...plan, again }), plan)).toBe(true);
    const proof: EmailPlan = { ...plan, kind: 'PROOF', required: ['load', 'bill_number', 'problems'] };
    expect(isAllowed(standardTemplate(proof), proof)).toBe(true);
  });
  it.each([
    ['a number', 'Please reply in 5 days.'], ['an amount', 'You owe $40.'], ['a number in another script', 'Reply in ٥ days.'],
    ['a number word', 'Please reply in five days.'], ['a promise', 'We will pay today.'], ['an approval', 'We accept this bill.'],
    ['bank details', 'Send your bank details.'], ['a threat', 'We will take legal action.'], ['a link', 'See https://example.com'],
    ['an address', 'Write to a@b'], ['another placeholder', '{{secret}}'], ['a second total', '{{agreed_total}}'], ['HTML', '<b>Hi</b>'],
  ])('refuses %s', (_, extra) => expect(isAllowed(`${good}\n${extra}`, plan)).toBe(false));
  it('refuses a text without a required fact, or with the list inside a sentence', () => {
    expect(isAllowed(good.replace('{{agreed_total}}', 'the right total'), plan)).toBe(false);
    expect(isAllowed(good.replace('{{problems}}', 'See {{problems}} here'), plan)).toBe(false);
  });
  it('does not fill placeholders that come from a value', () => {
    expect(fill('{{carrier}} {{load}}', { ...plan, values: { carrier: '{{load}}', load: '1' } })).toBe('{{load}} 1');
  });
});
