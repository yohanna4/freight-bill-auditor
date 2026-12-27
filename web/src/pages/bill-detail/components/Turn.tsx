import { Bot, CircleCheck, Clock, RefreshCw } from 'lucide-react';
import type { Api } from '../../../api/client';
import type { Doing, IssueDetail } from '../../../api/types';
import { Spinner } from '../../../components/Spinner';
import { describeDoing } from '../../../lib/agent-status';
import { money, nextStep } from '../../../lib/format';

/** Whose turn it is, and what comes next. The loader turns only while the agent really works. */
export function Turn({ bill, doing, busy, check }: { bill: IssueDetail; doing: Doing | null; busy: boolean; check: () => void }) {
  const working = bill.group === 'AGENT' && (busy || doing !== null);
  const theirs = bill.state === 'WAITING_FOR_REPLY';
  const Icon = bill.group === 'DONE' ? CircleCheck : theirs ? Clock : Bot;
  return (
    <header className={`turn ${bill.group.toLowerCase()}`}>
      {/* A small light marks what waits for a person, as on the list. */}
      {bill.group === 'YOU' ? <span className="light" /> : <span className="dot">{working ? <Spinner /> : <Icon />}</span>}
      <div>
        <h2>{nextStep(bill)}</h2>
        {/* When it is a person's turn, the heading already asks them to do something. */}
        {bill.group !== 'YOU' && (
          <p role="status">
            {working ? `The agent is working: ${describeDoing(doing ?? { step: 'GETTING_EMAIL', subject: null, position: null, of: null })}…`
              : bill.group === 'DONE' ? 'Done'
                : theirs ? 'Waiting for the trucking company' : 'The agent does this at the next check'}
          </p>
        )}
      </div>
      {bill.savedCents > 0 && <p className="saved"><b>Saved {money(bill.savedCents)}</b> on this bill</p>}
      {bill.group === 'AGENT' && !working && !theirs && <button className="btn" onClick={check}><RefreshCw />Check now</button>}
    </header>
  );
}
