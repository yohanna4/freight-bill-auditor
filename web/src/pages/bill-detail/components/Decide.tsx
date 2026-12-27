import { useState } from 'react';
import { Check, Clock, Mail } from 'lucide-react';
import type { Choice } from '../../../api/types';
import { Spinner } from '../../../components/Spinner';
import { money } from '../../../lib/format';
import { useDecision, type PanelProps } from './use-decision';

const CONFIRM: Partial<Record<Choice, string>> = {
  WAS_SENT: 'You found the email in the Sent folder? The agent will wait for their reply.',
};

/** These only prepare an email, which still needs approval, so they are not asked twice. */
const WRITES: Choice[] = ['WRITE_EMAIL', 'MORE_TIME'];

const ICONS: Partial<Record<Choice, typeof Check>> = { WRITE_EMAIL: Mail, MORE_TIME: Clock };

/** What a person can choose for a bill on hold. */
export function Decide(props: PanelProps) {
  const { bill, api } = props;
  const { busy, problem, save } = useDecision(props);
  const [chosen, setChosen] = useState<Choice | null>(null);
  const known = bill.agreedCents !== null && bill.billedCents !== null;
  const names: Record<Choice, string> = {
    PAY_AGREED: known ? `Pay the agreed ${money(bill.agreedCents!)}` : 'Pay the agreed amount',
    PAY_BILLED: known ? `Pay the billed ${money(bill.billedCents!)}` : 'I checked it, OK to pay',
    WRITE_EMAIL: 'Write them an email',
    MORE_TIME: 'Ask them for more time',
    WAS_SENT: 'It was sent',
    AGREED: 'Yes, we agreed',
    NOT_AGREED: 'No, we did not',
  };
  const decide = (choice: Choice) => save(
    () => api.answer(bill.id, bill.version, choice),
    (after) => (WRITES.includes(choice) ? (after.draft ? 'The email is ready to read' : 'The email will be written at the next check') : choice === 'WAS_SENT' ? 'Waiting for their reply' : 'Marked OK to pay'),
    () => setChosen(null),
  );
  // Writing an email changes nothing yet, because it still needs approval.
  const pick = (choice: Choice) => (WRITES.includes(choice) ? void decide(choice) : setChosen(choice));
  return (
    <section className="part">
      <h3>{bill.askPrice ? 'Or decide without a price' : 'What now?'}</h3>
      {problem}
      {chosen ? (
        <>
          <p>{CONFIRM[chosen] ?? `${names[chosen]}? This marks the bill OK to pay and saves your name. The agent never pays anyone.`}</p>
          <div className="acts">
            <button className="btn main" disabled={busy} onClick={() => void decide(chosen)}>{busy ? 'Saving…' : chosen === 'WAS_SENT' ? 'Yes, it was sent' : 'Yes, mark OK to pay'}</button>
            <button className="btn" disabled={busy} onClick={() => setChosen(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          {busy ? <p className="working" role="status"><Spinner />Writing the email…</p> : <p>The bill stays on hold until you choose.</p>}
          <div className="acts">
            {bill.choices.map((choice) => {
              const Icon = ICONS[choice] ?? Check;
              return <button key={choice} className="btn" disabled={busy} onClick={() => pick(choice)}><Icon />{names[choice]}</button>;
            })}
          </div>
        </>
      )}
    </section>
  );
}
