import { useState } from 'react';
import { Pencil, Send, X } from 'lucide-react';
import type { IssueDetail } from '../../../api/types';
import { useDecision, type PanelProps } from './use-decision';

const DRAFT_TITLES: Record<NonNullable<IssueDetail['draft']>['kind'], string> = {
  DISPUTE: 'Email to fix it', PROOF: 'Email to ask for proof', CORRECTION: 'Email to ask for the corrected bill', REMINDER: 'Reminder to send', MORE_TIME: 'Email to ask for more time',
};
const LONGEST_EMAIL = 5000;

/** The email that waits for approval. */
export function EmailToSend(props: PanelProps & { draft: NonNullable<IssueDetail['draft']> }) {
  const { bill, draft, api } = props;
  const { busy, problem, save } = useDecision(props);
  const [mode, setMode] = useState<'READ' | 'EDIT' | 'REJECT'>('READ');
  /** The version that was on the screen when editing began. A refresh must not approve something newer. */
  const [edit, setEdit] = useState({ text: '', version: 0 });
  const outOfDate = mode === 'EDIT' && edit.version !== bill.version;
  const back = () => setMode('READ');

  const approve = () => save(
    () => (mode === 'EDIT' ? api.approve(bill.id, edit.version, edit.text) : api.approve(bill.id, bill.version)),
    (after) => (!after.draft ? 'Email sent' : after.draft.needsApproval ? 'Not sent. Something changed, so look again' : 'Approved. It goes out at the next check'),
  );
  const reject = () => save(() => api.reject(bill.id, bill.version), () => 'Rejected. The bill is on hold', back);

  return (
    <section className="part approve">
      <h3 className="hidden">{DRAFT_TITLES[draft.kind]}</h3>
      <div className="message">
        <dl className="mailhead"><div><dt>To</dt><dd>{draft.to}</dd></div><div><dt>Subject</dt><dd>{draft.subject}</dd></div></dl>
        {mode === 'EDIT'
          ? <textarea aria-label="Email text" value={edit.text} maxLength={LONGEST_EMAIL} onChange={(event) => setEdit({ ...edit, text: event.target.value })} autoFocus />
          : <p className="mail">{draft.body}</p>}
      </div>
      {problem}
      {outOfDate && <p className="red" role="alert">This bill changed while you were editing. Copy anything you need, then cancel to see the new email.</p>}
      {!draft.needsApproval && <p className="soft">{draft.approvedBy ? `Approved by ${draft.approvedBy}. ` : ''}It goes out at the next check, unless the agent is paused.</p>}
      {mode === 'REJECT' && <p>Reject this email? Nothing is sent, and the bill stays on hold until you choose what to do.</p>}
      <div className="acts">
        {mode === 'REJECT' ? (
          <>
            <button className="btn danger" disabled={busy} onClick={() => void reject()}>{busy ? 'Saving…' : 'Yes, reject it'}</button>
            <button className="btn" disabled={busy} onClick={back}>Cancel</button>
          </>
        ) : (
          <>
            {draft.needsApproval && (
              <button className="btn main" disabled={busy || outOfDate || (mode === 'EDIT' && !edit.text.trim())} onClick={() => void approve()}><Send />{busy ? 'Sending…' : 'Approve and send'}</button>
            )}
            {mode === 'EDIT' ? <button className="btn" disabled={busy} onClick={back}>Cancel</button> : (
              <>
                {draft.needsApproval && <button className="btn" disabled={busy} onClick={() => { setEdit({ text: draft.body, version: bill.version }); setMode('EDIT'); }}><Pencil />Edit</button>}
                <button className="btn" disabled={busy} onClick={() => setMode('REJECT')}><X />Reject</button>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
