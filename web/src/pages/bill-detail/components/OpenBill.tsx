import { Mail } from 'lucide-react';
import type { IssueDetail } from '../../../api/types';
import { OpenFile, type OpenFileProps } from './OpenFile';

/** Shows an email in the history below, for a bill that was typed and has no file. */
function showEmail(emailId: string) {
  const email = document.getElementById(`email-${emailId}`) as HTMLDetailsElement | null;
  if (!email) return;
  email.closest<HTMLDetailsElement>('.history')!.open = true;
  email.open = true;
  email.querySelector('summary')!.focus();
}

/** One button for the bill whose amounts are on this page, however many bills came in the same email. */
export function OpenBill({ bill, ...tools }: Pick<OpenFileProps, 'api' | 'say'> & { bill: IssueDetail }) {
  const read = (emailId: string) => <button className="btn" onClick={() => showEmail(emailId)}><Mail />Read their email</button>;
  const { source } = bill;
  if (source?.file) {
    const name = source.several && bill.billNumber ? `Open bill ${bill.billNumber}` : 'Open their bill';
    return <OpenFile issueId={bill.id} emailId={source.emailId} {...source.file} {...tools}>{name}</OpenFile>;
  }
  if (source) return read(source.emailId);
  // The agent could not read a bill, so the file names are shown and nothing is guessed.
  const email = bill.emails.filter(({ direction }) => direction === 'IN').sort((a, b) => a.at.localeCompare(b.at))[0];
  if (!email) return null;
  if (email.attachments.length === 0) return read(email.id);
  return email.attachments.map(({ filename }, number) => <OpenFile key={number} issueId={bill.id} emailId={email.id} number={number} filename={filename} {...tools} />);
}
