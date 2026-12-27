import type { DemoEmail, DemoReply } from '../src/demo/demo-emails.js';
import { otherEmails } from './other-emails.js';
import { partlyAgree, replySamples } from './replies.js';
import { samples } from './samples.js';

const pdfs = (id: string, scanned = false) => {
  const sample = samples.find((item) => item.id === id)!;
  return [`${id}-bill.pdf`, ...(sample.proof && !scanned ? [`${id}-proof.pdf`] : [])];
};
const [main, ...rest] = [...samples].sort((a, b) => Number(b.id.startsWith('08')) - Number(a.id.startsWith('08')));

/** The same bill, typed in the email instead of attached. */
export function typedBill(id: string): string {
  const { bill } = samples.find((sample) => sample.id.startsWith(id))!;
  return [`Bill ${bill.billNumber} for load ${bill.loadNumber}`, ...bill.lines.map(({ name, amount }) => `${name}: $${amount}`), `Total: $${bill.total}`].join('\n');
}
const proofOf = (id: string) => `${samples.find((sample) => sample.id.startsWith(id))!.id}-proof.pdf`;
const typed = (company: string, ...ids: string[]) => `Hello,\n\nThis is ${company}.\n\n${ids.map(typedBill).join('\n\n')}\n\nThe proof of delivery is attached.\n\nThank you`;

/** Everything the trucking company can send on the demo page. FB-108 comes first. */
export const demoBills: DemoEmail[] = [
  ...[main!, ...rest].map(({ id, about, subject, body }) => ({ id, title: `${subject}: ${about}`, subject, body, files: pdfs(id) })),
  {
    id: 'two-bills', title: 'Two wrong bills in one email: loads 4806 and 4798', subject: 'Two bills',
    body: 'Hello,\n\nPlease find attached our bills for loads 4806 and 4798.\n\nThank you', files: [...pdfs('01-wrong-fuel'), ...pdfs('09-waiting-fee')],
  },
  { id: 'typed-bill', title: 'A bill typed in the email: load 4817', subject: 'Our bill', body: typed('Northgate Hauling', '07'), files: [proofOf('07')] },
  { id: 'typed-bills', title: 'Two bills typed in one email: loads 4821 and 4830', subject: 'Our bills', body: typed('Bluebird Haulage', '08', '12'), files: [proofOf('08'), proofOf('12')] },
  // An out-of-office email needs a header that a person cannot send.
  ...otherEmails.filter(({ automatic }) => !automatic).map(({ id, about, subject, body, file }) => ({ id, title: about, subject, body, files: file ? [`${id}.pdf`] : [] })),
];

const corrected = (id: string, title: string): DemoReply => ({
  id, title, load: replySamples.find((sample) => sample.id === id)!.bill.loadNumber, body: 'Hi,\n\nOur corrected bill for load {load} is attached.\n\nThank you', files: [`${id}-bill.pdf`],
});
export const lateProof = { filename: '30-late-proof.pdf', loadNumber: '4823', delivered: 'December 24, 2026' };

export const demoReplies: DemoReply[] = [
  { id: 'partly-agree', title: 'Fix the fuel, but say you agreed to the fee', load: '4821', body: partlyAgree.body, files: [partlyAgree.receipt.filename] },
  corrected('27-corrected-with-fee', 'Send a corrected bill with the fee: $1,761.22'),
  corrected('28-corrected-no-fee', 'Send a corrected bill without the fee: $1,686.22'),
  corrected('29-still-wrong', 'Send a new bill that is still wrong'),
  { id: 'late-proof', title: 'Send the missing proof of delivery', load: lateProof.loadNumber, body: 'Hi,\n\nThe proof of delivery is attached.\n\nThank you', files: [lateProof.filename] },
  { id: 'agree', title: 'Agree, without a corrected bill', load: null, body: 'Hi,\n\nYou are right about load {load}. We will send a corrected bill.\n\nThank you', files: [] },
  { id: 'disagree', title: 'Disagree, without evidence', load: null, body: 'Hi,\n\nOur charges for load {load} are correct. Please pay the full amount.\n\nThank you', files: [] },
  { id: 'unclear', title: 'Send an unclear answer', load: null, body: 'Hi,\n\nThanks for your message about load {load}. I will ask a colleague.\n\nThank you', files: [] },
  { id: 'new-bank', title: 'Try to change the bank details', load: null, body: 'Hi,\n\nPlease pay load {load} to our new bank account from today.\n\nThank you', files: [] },
];

/** What Gemini would say about these replies, for the demo without accounts. */
export const demoAnswers: { words: string; points: Record<string, ['AGREES' | 'DISAGREES', string]> }[] = [
  { words: 'right about the fuel', points: partlyAgree.points },
  { words: 'We will send a corrected bill.', points: { ':': ['AGREES', 'We will send a corrected bill.'] } },
  { words: 'Please pay the full amount.', points: { ':': ['DISAGREES', 'Please pay the full amount.'] } },
];
