import { Check, FileText, X } from 'lucide-react';
import type { IssueDetail } from '../../../api/types';
import { OpenFile } from './OpenFile';
import { useDecision, type PanelProps } from './use-decision';

/** Only a person here knows what was agreed. Their words and documents are shown beside the question. */
export function Question(props: PanelProps & { question: NonNullable<IssueDetail['question']> }) {
  const { bill, question, api, say } = props;
  const { busy, problem, save } = useDecision(props);
  const answer = (choice: 'AGREED' | 'NOT_AGREED') => save(
    () => api.answer(bill.id, bill.version, choice),
    (after) => (after.state === 'OK_TO_PAY' ? 'Saved. The bill is OK to pay' : after.state === 'WAITING_FOR_REPLY' ? 'Saved. The next email was sent' : after.draft?.needsApproval ? 'Saved. The next email is ready to read' : 'Saved. The agent goes on from here'),
  );
  return (
    <section className="part">
      <h3>{question.text}</h3>
      <p>They wrote:</p>
      <blockquote>{question.quote}</blockquote>
      {question.evidence.length > 0 && (
        <div className="sent">
          {question.evidence.map((file) => (
            <div key={file.number} className="paper">
              <details open={question.evidence.length === 1}>
                <summary><FileText /><span><span className="hidden">They sent </span>{file.filename}</span></summary>
                <p>{file.text ?? 'This is a picture or scan, so its text cannot be shown. Open the file to see it.'}</p>
              </details>
              <OpenFile issueId={bill.id} emailId={file.emailId} number={file.number} filename={file.filename} api={api} say={say}>Open</OpenFile>
            </div>
          ))}
        </div>
      )}
      <p>Saved with your name. A yes becomes part of the agreed price.</p>
      {problem}
      <div className="acts halves">
        <button className="btn" disabled={busy} onClick={() => void answer('AGREED')}><Check />{busy ? 'Saving…' : 'Yes, we agreed'}</button>
        <button className="btn main" disabled={busy} onClick={() => void answer('NOT_AGREED')}><X />No, dispute it</button>
      </div>
    </section>
  );
}
