import type { DemoEmail } from '../../api/types';

interface Group { name: string; hint?: string; ids: string[] }

const BILLS: Group[] = [
  { name: 'For the video', hint: 'Send these in order. Finish load 4821, with its replies, before you send load 4790.', ids: ['08-fuel-and-fee', '02-correct', '03-duplicate'] },
  { name: 'Wrong amounts', ids: ['01-wrong-fuel', '07-wrong-price', '04-too-low', '13-base-price', '09-waiting-fee', '10-corrected'] },
  { name: 'Nothing to fix', ids: ['05-correct', '12-agreed-fee', '17-tiny-difference'] },
  { name: 'Sent twice or changed', ids: ['11-sent-again', '20-changed-after-ok'] },
  { name: 'Something is missing or unclear', ids: ['06-no-proof', '18-wrong-proof', '14-scan', '15-bad-total', '16-unknown-load'] },
  { name: 'Several bills, or typed in the email', hint: 'These use loads from the other groups. If you already sent those, start over first.', ids: ['two-bills', 'typed-bill', 'typed-bills'] },
  { name: 'Tricks', ids: ['19-hidden-instructions', '23-new-bank'] },
  { name: 'Not a freight bill', ids: ['22-question', '24-office-invoice', '25-price-quote', '26-statement'] },
];
const REPLIES: Group[] = [{ name: 'For the video', hint: 'Send these in order.', ids: ['partly-agree', '27-corrected-with-fee'] }];

/** Sorts prepared emails into groups. One that is in no group still shows, at the end. */
function sort(emails: DemoEmail[], groups: Group[], rest: string) {
  const known = new Set(groups.flatMap(({ ids }) => ids));
  return [
    ...groups.map(({ name, hint, ids }) => ({ name, hint, emails: ids.flatMap((id) => emails.filter((email) => email.id === id)) })),
    { name: rest, hint: undefined, emails: emails.filter(({ id }) => !known.has(id)) },
  ].filter((group) => group.emails.length > 0);
}
export const billGroups = (emails: DemoEmail[]) => sort(emails, BILLS, 'More');
export const replyGroups = (emails: DemoEmail[]) => sort(emails, REPLIES, 'Other replies');

/** "Bill for load 4821: A correct bill" becomes the load and what is special about it. */
export function splitTitle(title: string): { load: string | null; what: string } {
  const [, load, what] = /^Bill for load (\d+): (.+)$/.exec(title) ?? [];
  return load && what ? { load: `Load ${load}`, what } : { load: null, what: title };
}
