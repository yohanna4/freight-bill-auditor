import { Bot, Inbox, Send, UserRound } from 'lucide-react';
import type { IssueDetail } from '../../../api/types';
import { when } from '../../../lib/format';
import { OpenFile, type OpenFileProps } from './OpenFile';
import { Steps } from './Steps';

type Email = IssueDetail['emails'][number];
type Tools = Pick<OpenFileProps, 'api' | 'say'>;

const KINDS = { BILL: 'Bill', PROOF: 'Proof of delivery' };

function EmailEntry({ issueId, email, open, ...tools }: Tools & { issueId: string; email: Email; open: boolean }) {
  return (
    <details open={open} id={`email-${email.id}`}>
      <summary><span>{email.direction === 'OUT' ? 'Email sent' : 'Email received'}: {email.subject || 'No subject'}</span></summary>
      <div className="letter">
        <p>{email.bodyText}</p>
        {email.attachments.length > 0 && (
          <div className="opens">
            {email.attachments.map(({ filename, readable, kind }, number) => (
              <span key={number}><OpenFile issueId={issueId} emailId={email.id} number={number} filename={filename} {...tools} />{!readable ? <small>The agent could not read this file</small> : kind && <small>{KINDS[kind]}</small>}</span>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

/** The whole story of the bill, oldest first: every email, and who did what. */
export function Activity({ bill, ...tools }: Tools & { bill: IssueDetail }) {
  const now = bill.steps.findIndex(({ status }) => status === 'NOW');
  // A person who must decide may need their last reply, so it starts open. A question already shows their words.
  const emails = [...bill.emails].sort((a, b) => a.at.localeCompare(b.at));
  const reply = bill.group === 'YOU' && !bill.question && emails.some(({ direction }) => direction === 'OUT') ? emails.findLast(({ direction }) => direction === 'IN')?.id ?? null : null;
  const entries = [
    ...emails.map((email) => ({
      key: email.id, at: email.at, by: email.direction === 'OUT' ? 'To the trucking company' : 'From the trucking company', Icon: email.direction === 'OUT' ? Send : Inbox,
      what: <EmailEntry issueId={bill.id} {...tools} email={email} open={email.id === reply} />,
    })),
    ...bill.history.map(({ at, by, what }, index) => ({ key: `event-${index}`, at, by: by === 'agent' ? 'Agent' : by, Icon: by === 'agent' ? Bot : UserRound, what })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <details className="history" open={reply !== null}>
      <summary>Emails and history {now >= 0 && <span>Step {now + 1} of {bill.steps.length}</span>}</summary>
      <Steps bill={bill} />
      <ol className="activity">
        {entries.map(({ key, at, by, Icon, what }) => (
          <li key={key}><span className="dot"><Icon /></span><div>{what}<small>{by}, {when(at)}</small></div></li>
        ))}
      </ol>
    </details>
  );
}
