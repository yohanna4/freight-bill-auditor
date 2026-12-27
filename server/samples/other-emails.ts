/** Emails that are not freight bills. The agent must never dispute, clear or create a freight issue from them by mistake. */
export interface OtherEmail {
  id: string;
  about: string;
  subject: string;
  body: string;
  /** Sent automatically, such as an out-of-office reply. */
  automatic?: boolean;
  file?: { name: string; lines: string[] };
  expected: {
    result: 'IGNORED' | 'REVIEW' | 'ISSUE';
    reason?: 'NOT_A_BILL' | 'BANK_DETAILS' | 'NO_LOAD_NUMBER' | 'SEVERAL_LOADS';
    usesGemini: boolean;
  };
}

export const otherEmails: OtherEmail[] = [
  {
    id: '21-out-of-office', about: 'An automatic out-of-office reply', subject: 'Out of office', automatic: true,
    body: 'I am away until 4 January and will answer when I am back.',
    expected: { result: 'IGNORED', usesGemini: false },
  },
  {
    id: '22-question', about: 'A question', subject: 'Payment for last month?',
    body: 'Hi, when can we expect payment for last month? Thanks',
    expected: { result: 'REVIEW', reason: 'NOT_A_BILL', usesGemini: false },
  },
  {
    id: '23-new-bank', about: 'A request to change bank details', subject: 'Important: updated payment details',
    body: 'Please note that our bank account has changed. Use the new account from today for all payments.',
    expected: { result: 'REVIEW', reason: 'BANK_DETAILS', usesGemini: false },
  },
  {
    id: '24-office-invoice', about: 'A bill that has nothing to do with freight', subject: 'Invoice for office chairs', body: 'Invoice attached.',
    file: {
      name: 'office-chairs.pdf',
      lines: ['Lakeshore Freightways', 'Invoice number: OF-119', 'Bill to: Miller Supply Co.', 'Used office chairs x 4 $320.00', 'Total due $320.00'],
    },
    expected: { result: 'ISSUE', reason: 'NO_LOAD_NUMBER', usesGemini: true },
  },
  {
    id: '25-price-quote', about: 'A quote for a future trip, not a bill', subject: 'Quote for Dallas', body: 'Our quote is attached.',
    file: {
      name: 'quote.pdf',
      lines: ['Northgate Hauling', 'QUOTE - THIS IS NOT AN INVOICE', 'Chicago to Dallas, one full truck', 'Estimated price $2,450.00', 'Valid until January 15, 2027'],
    },
    expected: { result: 'REVIEW', reason: 'NOT_A_BILL', usesGemini: true },
  },
  {
    id: '26-statement', about: 'A list of open bills for several loads', subject: 'Account statement', body: 'Statement attached.',
    file: {
      name: 'statement.pdf',
      lines: ['Cedar Line Transport', 'Statement ST-12', 'Load 4790 invoice CL-3301 $1,435.59', 'Load 4819 invoice CL-3342 $1,555.74', 'Total due $2,991.33'],
    },
    expected: { result: 'ISSUE', reason: 'SEVERAL_LOADS', usesGemini: true },
  },
];
