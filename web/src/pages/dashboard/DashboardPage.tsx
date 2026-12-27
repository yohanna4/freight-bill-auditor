import { useCallback } from 'react';
import { ArrowRight, CircleCheck } from 'lucide-react';
import type { Api } from '../../api/client';
import { Heading } from '../../components/Heading';
import { Link } from '../../components/Link';
import { Screen } from '../../components/Screen';
import { Spinner } from '../../components/Spinner';
import { useDoing } from '../../hooks/use-doing';
import { useLoaded } from '../../hooks/use-loaded';
import { describeDoing, describeLast, problems } from '../../lib/agent-status';
import { money } from '../../lib/format';

const SHOWN = 4;

/** The whole business in one look: four numbers, what waits for a person, and what the agent did last. */
export function DashboardPage({ api }: { api: Api }) {
  const loaded = useLoaded(useCallback(async () => {
    const [issues, status, settings] = await Promise.all([api.issues(), api.status(), api.settings()]);
    return { ...issues, status, paused: settings.paused };
  }, [api]));
  const { reload } = loaded;
  const doing = useDoing(api, Boolean(loaded.data?.status.doing), useCallback(() => void reload(), [reload]));
  return (
    <>
      <Heading name="Dashboard">Dashboard</Heading>
      <Screen loaded={loaded}>
        {({ items, savedCents, status, paused }) => {
          const count = (group: (typeof items)[number]['group']) => items.filter((issue) => issue.group === group).length;
          const yours = items.filter(({ group }) => group === 'YOU');
          const now = doing ?? status.doing;
          const late = now ? [] : problems(status);
          return (
            <>
              <dl className="tiles">
                <div className="card tile you"><dt>To review</dt><dd>{count('YOU')}</dd></div>
                <div className="card tile"><dt>In progress</dt><dd>{count('AGENT')}</dd></div>
                <div className="card tile"><dt>Done</dt><dd>{count('DONE')}</dd></div>
                <div className="card tile saved"><dt>Saved</dt><dd>{money(savedCents)}</dd></div>
              </dl>
              <section className="card waiting">
                <header><h2>Waiting for you</h2>{yours.length > 0 && <Link href="/bills">Review all<ArrowRight /></Link>}</header>
                {yours.length === 0 && <p className="soft clear"><CircleCheck className="green" />Nothing needs you right now.</p>}
                <ul>
                  {yours.slice(0, SHOWN).map(({ id, carrierName, loadNumber, label }) => (
                    <li key={id}>
                      <Link href={`/bills/${id}`}>
                        <span><b>{carrierName}</b><small>{id}{loadNumber && ` · Load ${loadNumber}`}</small></span>
                        <span className={`label ${label.tone.toLowerCase()}`}>{label.text}</span><ArrowRight />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
              <section className={late.length > 0 ? 'card agentbar late' : 'card agentbar'} aria-label="The agent">
                {now ? <Spinner /> : <span className="light" />}
                <div role="status">
                  <p>{now ? `${describeDoing(now)}…` : describeLast(status)}</p>
                  {late.map(({ text }) => <p className="label amber" key={text}>{text}</p>)}
                  {paused && <p className="label amber">Paused. No emails are going out</p>}
                </div>
              </section>
            </>
          );
        }}
      </Screen>
    </>
  );
}
