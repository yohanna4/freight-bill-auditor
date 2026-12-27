import { useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import type { Api } from '../../../api/client';
import type { EmailSummary, ReviewEmail as Review } from '../../../api/types';
import { useAction } from '../../../hooks/use-action';
import { when } from '../../../lib/format';

const REASONS: Record<NonNullable<EmailSummary['reviewReason']>, string> = {
  UNKNOWN_SENDER: 'From an address you don’t work with. The agent did not open it',
  SENDER_NOT_VERIFIED: 'Gmail could not confirm the sender. It may be fake, so the agent did not open it',
  NOT_A_BILL: 'Not a bill, so it needs your reply',
  UNREADABLE_FILE: 'One of its files could not be read. Open the email in Gmail and check that file',
  AFTER_FINISHED: 'About a bill that is already finished. It may already be paid',
  BANK_DETAILS: 'Says bank details changed. Call them on a number you already have before you act',
};

/** An email the agent could not place, for a person to look at. */
export function ReviewEmail({ email, api, say, done }: { email: Review; api: Api; say: (text: string) => void; done: () => Promise<void> }) {
  const { busy, run } = useAction();
  const [failed, setFailed] = useState(false);
  const [about, setAbout] = useState('');
  const save = (work: () => Promise<unknown>, message?: string) => run(async () => {
    setFailed(false);
    try {
      await work();
      if (message) say(message);
      await done();
    } catch {
      setFailed(true);
    }
  });
  return (
    <li className="card bill">
      <b>{email.subject || 'No subject'}</b>
      <span className="soft">{email.from}, {when(email.receivedAt)}</span>
      <span className={email.reviewReason === 'BANK_DETAILS' ? 'red' : 'soft'}>{email.reviewReason && REASONS[email.reviewReason]}</span>
      {failed && <span className="red" role="alert">This was not saved. Try again.</span>}
      <span className="mailacts">
        {email.canBeAbout.length > 0 && (
          <>
            <select aria-label={`Which bill is this about: ${email.subject || 'this email'}`} value={about} disabled={busy} onChange={(event) => setAbout(event.target.value)}>
              <option value="">Which bill is this about?</option>
              {email.canBeAbout.map((issue) => <option key={issue.id} value={issue.id}>{issue.id}, {issue.title}</option>)}
            </select>
            {about && <button className="btn main" disabled={busy} onClick={() => void save(() => api.link(email.id, about), `Linked to ${about}. The agent reads it at the next check`)}><Link2 />Link</button>}
          </>
        )}
        <button className="btn" disabled={busy} onClick={() => void save(() => api.seen(email.id))} aria-label={`Mark done: ${email.subject || 'this email'}`}><Check />Mark done</button>
      </span>
    </li>
  );
}
