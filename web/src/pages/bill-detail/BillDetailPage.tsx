import { useCallback } from 'react';
import type { Api } from '../../api/client';
import type { IssueDetail } from '../../api/types';
import { Back } from '../../components/Back';
import { Heading } from '../../components/Heading';
import { Screen } from '../../components/Screen';
import { useAction } from '../../hooks/use-action';
import { useDoing } from '../../hooks/use-doing';
import { useLoaded } from '../../hooks/use-loaded';
import { money } from '../../lib/format';
import { AgreedPrice } from './components/AgreedPrice';
import { Decide } from './components/Decide';
import { EmailToSend } from './components/EmailToSend';
import { Question } from './components/Question';
import { Turn } from './components/Turn';
import { Why } from './components/Why';

/** The amount that is wrong is the first thing to see. */
function Title({ bill }: { bill: IssueDetail }) {
  if (bill.group === 'DONE' || !bill.differenceCents) return bill.title;
  const amount = money(bill.differenceCents);
  const [before, after] = bill.title.split(amount);
  return after === undefined ? bill.title : <>{before}<span className="red">{amount}</span>{after}</>;
}

export function BillDetailPage({ id, api, say }: { id: string; api: Api; say: (text: string) => void }) {
  const loaded = useLoaded(useCallback(() => api.issue(id), [api, id]));
  const { reload } = loaded;
  // Shows a new reply or result as soon as the agent has handled it.
  const { busy, run } = useAction();
  const doing = useDoing(api, busy, useCallback(() => void reload(), [reload]));
  const check = () => void run(async () => {
    try {
      const result = await api.checkNow();
      if ('alreadyRunning' in result) say('A check is already running');
      else if (result.errors.some((code) => !code.startsWith('EIA_'))) say('Part of the check failed. The agent will try again');
    } catch {
      say('The check failed. Try again');
    }
    await reload();
  });
  return (
    <>
      <Back />
      <Screen loaded={loaded} missing="This bill was not found.">
        {(bill) => (
          <>
            <Heading name={bill.id}><Title bill={bill} /></Heading>
            <p className="iss">{[bill.id, bill.loadNumber && `load ${bill.loadNumber}`, bill.billNumber && `bill ${bill.billNumber}`].filter(Boolean).join(' · ')}</p>
            {/* What is wrong, what to do, then why. */}
            <div className="path">
              <section className="card task">
                <Turn bill={bill} doing={doing} busy={busy} check={check} />
                {bill.draft && <EmailToSend bill={bill} draft={bill.draft} api={api} say={say} loaded={loaded} />}
                {bill.question && <Question bill={bill} question={bill.question} api={api} say={say} loaded={loaded} />}
                {bill.askPrice && <AgreedPrice bill={bill} ask={bill.askPrice} api={api} say={say} loaded={loaded} />}
                {bill.choices.length > 0 && !bill.question && <Decide bill={bill} api={api} say={say} loaded={loaded} />}
              </section>
              <Why bill={bill} api={api} say={say} />
            </div>
          </>
        )}
      </Screen>
    </>
  );
}
