import { ArrowRight, Check } from 'lucide-react';
import type { IssueSummary } from '../../../api/types';
import { Link } from '../../../components/Link';
import { nextStep } from '../../../lib/format';

const BUTTONS = { APPROVE: 'Review and send', ANSWER: 'Answer question', DECIDE: 'Choose action' };

/** One bill: who sent it, the problem or result, and the job when it is a person's turn. */
export function BillCard({ issue }: { issue: IssueSummary }) {
  const { id, carrierName, label, about, group, task, loadNumber } = issue;
  return (
    <Link className="card bill" href={`/bills/${id}`}>
      <b>{carrierName}</b>
      <span className="soft">{id}{loadNumber && ` · Load ${loadNumber}`}</span>
      <span className={`label ${group === 'DONE' ? 'green' : label.tone.toLowerCase()}`}>{group === 'DONE' && <Check />}{label.text}</span>
      <span className="soft">{nextStep({ ...issue, next: about })}</span>
      {task ? <span className="btn main">{BUTTONS[task]}<ArrowRight /></span> : <span className="view">View details<ArrowRight /></span>}
    </Link>
  );
}
