import { useCallback } from 'react';
import { RefreshCw, Settings } from 'lucide-react';
import type { Api } from '../../api/client';
import { Heading } from '../../components/Heading';
import { Link } from '../../components/Link';
import { Screen } from '../../components/Screen';
import { Spinner } from '../../components/Spinner';
import { useAction } from '../../hooks/use-action';
import { useDoing } from '../../hooks/use-doing';
import { useLoaded } from '../../hooks/use-loaded';
import { describeDoing, describeLast, problems } from '../../lib/agent-status';
import { money } from '../../lib/format';
import { Board } from './components/Board';
import { ReviewEmail } from './components/ReviewEmail';

export function BillListPage({ api, say }: { api: Api; say: (text: string) => void }) {
  const load = useCallback(async () => {
    const [issues, review, status, settings] = await Promise.all([api.issues(), api.review(), api.status(), api.settings()]);
    return { ...issues, review, status, paused: settings.paused };
  }, [api]);
  const loaded = useLoaded(load);
  const { busy, run } = useAction();

  // Someone else, or the schedule, may have started the check.
  const { reload } = loaded;
  const started = busy || Boolean(loaded.data?.status.doing);
  const doing = useDoing(api, started, useCallback(() => void reload(), [reload]));
  const running = started || doing !== null;

  const check = () => run(async () => {
    try {
      const result = await api.checkNow();
      if ('alreadyRunning' in result) say('A check is already running');
      else if (result.emailsRead > 0) say(`Read ${result.emailsRead} new email${result.emailsRead === 1 ? '' : 's'}`);
      else say(result.errors.length > 0 ? 'The check could not finish. See the message above' : 'No new emails');
    } catch {
      say('The check failed. Try again');
    }
    await loaded.reload();
  });

  return (
    <Screen loaded={loaded}>
      {({ items, savedCents, review, status, paused }) => {
        const late = problems(status);
        const you = items.filter((issue) => issue.group === 'YOU');
        return (
          <>
            <div className={late.length > 0 && !running ? 'card agentbar late' : 'card agentbar'}>
              {running ? <Spinner /> : <span className="light" />}
              <div role="status">
                {running
                  ? <p>{describeDoing(doing ?? status.doing ?? { step: 'GETTING_EMAIL', subject: null, position: null, of: null })}…</p>
                  : <p>{describeLast(status)}</p>}
                {!running && late.map(({ text }) => <p className="label amber" key={text}>{text}</p>)}
                {paused && <p className="label amber">Paused. No emails are going out</p>}
              </div>
              {late.some(({ link }) => link) && <Link className="btn" href="/settings"><Settings />Open settings</Link>}
              {!running && <button className="btn" onClick={() => void check()}><RefreshCw />Check now</button>}
            </div>
            <div className="queue">
              <Heading name={you.length === 0 ? 'Review queue' : `(${you.length}) Review queue`}>Review queue</Heading>
              <div className="numbers">
                <p><b>{you.length}</b> to review</p>
                <p><b>{money(savedCents)}</b> saved</p>
              </div>
            </div>
            <Board items={items} otherCount={review.length} others={review.length > 0 && (
              <>
                <h3>Other emails to look at</h3>
                <ul className="cards">{review.map((email) => <ReviewEmail key={email.id} email={email} api={api} say={say} done={loaded.reload} />)}</ul>
              </>
            )} />
          </>
        );
      }}
    </Screen>
  );
}
