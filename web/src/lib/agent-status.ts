import type { Doing, Status } from '../api/types';
import { ago } from './format';

const older = (iso: string | null, minutes: number, now: number) => iso !== null && now - Date.parse(iso) > minutes * 60_000;

export function problems({ gmail, lastErrors, lastCheckAt, oldestWaitingAt, manyRejected, doing }: Status, now = Date.now()): { text: string; link?: boolean }[] {
  const list: { text: string; link?: boolean }[] = [];
  if (gmail.status === 'RECONNECT') list.push({ text: 'Gmail access has ended. Connect it again', link: true });
  if (gmail.status === 'NOT_CONNECTED') list.push({ text: 'Connect Gmail so the agent can start', link: true });
  // A number means that Gemini refused the request. Trying again does not help until somebody fixes the settings.
  if (lastErrors.some((code) => /^GEMINI_40[13]$/.test(code))) list.push({ text: 'Gemini refused the key. Fix GEMINI_API_KEY on the server, then check again' });
  else if (lastErrors.some((code) => /^GEMINI_\d/.test(code))) list.push({ text: 'Gemini refused the request. Check its key and model name on the server' });
  else if (lastErrors.some((code) => code.startsWith('GEMINI_'))) list.push({ text: 'Some emails are not read yet. The agent will try again' });
  if (lastErrors.some((code) => code.startsWith('EIA_'))) list.push({ text: 'Using saved diesel prices' });
  const other = lastErrors.some((code) => !/^(?:GEMINI_|EIA_|GMAIL_RECONNECT|GMAIL_NOT_CONNECTED)/.test(code));
  if (other) list.push({ text: 'Part of the last check failed. The agent will try again' });
  if (manyRejected) list.push({ text: 'Many bills have numbers that could not be confirmed' });
  if (!doing && older(lastCheckAt, 90, now)) list.push({ text: 'Email check is late' });
  else if (older(oldestWaitingAt, 120, now)) list.push({ text: 'A bill has waited more than 2 hours to be read' });
  return list;
}

export function describeDoing({ step, subject, position, of }: Doing): string {
  const email = subject ? `“${subject}”` : 'an email';
  const place = position && of && of > 1 ? ` (${position} of ${of})` : '';
  switch (step) {
    case 'GETTING_EMAIL': return 'Looking for new emails in Gmail';
    case 'GETTING_PRICES': return 'Getting the latest diesel prices';
    case 'READING': return `Reading ${email}${place}`;
    case 'COMPARING': return `Comparing ${email} with what you agreed${place}`;
    case 'WRITING': return 'Writing emails to trucking companies';
    case 'SENDING': return 'Sending approved emails';
    case 'CHECKING_AGAIN': return 'Checking bills that were waiting for a diesel price';
  }
}

/** What happened last, and what is waiting. */
export function describeLast({ lastCheckAt, lastRead, emailsWaitingToBeRead: waiting, nextToRead }: Status): string {
  if (!lastCheckAt) return 'Email has not been checked yet.';
  const read = lastRead === 0 ? 'no emails were read' : `${lastRead} email${lastRead === 1 ? ' was' : 's were'} read`;
  const next = nextToRead ? `“${nextToRead}”` : 'An email';
  const left = waiting === 0 ? '' : waiting === 1 ? ` ${next} is waiting to be read.` : ` ${next} and ${waiting - 1} more are waiting to be read.`;
  return `Last check ${ago(lastCheckAt)}: ${read}.${left}`;
}
