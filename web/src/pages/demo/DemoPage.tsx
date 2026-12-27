import { useCallback, useState } from 'react';
import { ExternalLink, Paperclip, RotateCcw, Send, Trash2 } from 'lucide-react';
import { ApiError, type Api } from '../../api/client';
import type { DemoEmail } from '../../api/types';
import { Heading } from '../../components/Heading';
import { Screen } from '../../components/Screen';
import { Spinner } from '../../components/Spinner';
import { useAction } from '../../hooks/use-action';
import { useDoing } from '../../hooks/use-doing';
import { useLoaded } from '../../hooks/use-loaded';
import { describeDoing } from '../../lib/agent-status';
import { billGroups, replyGroups, splitTitle } from './scenarios';

type Phase = 'NOTHING' | 'WAITING' | 'WORKING' | 'FINISHED';

/** Plays the trucking company at /demo: sends real emails to the agent, which then starts by itself. */
export function DemoPage({ api, say, go = (url) => window.location.assign(url) }: { api: Api; say: (text: string) => void; go?: (url: string) => void }) {
  const loaded = useLoaded(useCallback(() => api.demo(), [api]));
  const { busy, run } = useAction();
  const [sending, setSending] = useState('');
  const [asking, setAsking] = useState(false);
  const [phase, setPhase] = useState<Phase>('NOTHING');
  const { reload } = loaded;
  const doing = useDoing(api, phase === 'WAITING' || phase === 'WORKING', useCallback(() => {
    setPhase((before) => (before === 'NOTHING' ? before : 'FINISHED'));
    void reload();
  }, [reload]));

  const send = (id: string, issueId?: string) => run(async () => {
    setSending(`${issueId ?? ''}${id}`);
    try {
      await api.sendDemo(id, issueId);
      setPhase('WAITING');
      say('Email sent');
    } catch (problem) {
      const early = issueId && problem instanceof ApiError && problem.status === 409;
      say(early ? 'The agent’s email has not arrived there yet. Try again in a moment' : 'This was not sent. Try again');
    } finally {
      setSending('');
    }
  });
  const startOver = () => run(async () => {
    setSending('START_OVER');
    try {
      await api.startDemoOver();
      setPhase('NOTHING');
      say('Everything is cleared. You can send any bill again');
    } catch (problem) {
      say(problem instanceof ApiError && problem.status === 409 ? 'The agent is still working. Try again in a moment' : 'This did not finish. Try again');
    } finally {
      setSending('');
      setAsking(false);
    }
    await reload();
  });
  const connect = () => run(async () => {
    try {
      go((await api.connectDemo()).url);
    } catch {
      say('Gmail could not be opened. Try again');
    }
  });
  const scenario = ({ id, title, subject, body, files }: DemoEmail, issueId?: string) => {
    const { load, what } = splitTitle(title);
    return (
      <li className="scenario" key={id}>
        <details>
          <summary><span>{what}{load && <small>{load}</small>}</span></summary>
          {subject && <p><b>{subject}</b></p>}
          <blockquote>{body}</blockquote>
          {files.length > 0 && <p className="soft file"><Paperclip />{files.join(', ')}</p>}
        </details>
        <button className="btn" disabled={busy} aria-label={`Send: ${title}`} onClick={() => void send(id, issueId)}><Send />{sending === `${issueId ?? ''}${id}` ? 'Sending…' : 'Send'}</button>
      </li>
    );
  };
  // The first group is open, because it is the one to start with.
  const grouped = (groups: ReturnType<typeof billGroups>, issueId?: string) => groups.map(({ name, hint, emails }, index) => (
    <details className="kind" key={name} open={index === 0}>
      <summary>{name}<small>{emails.length}</small></summary>
      {hint && <p className="soft">{hint}</p>}
      <ul>{emails.map((email) => scenario(email, issueId))}</ul>
    </details>
  ));

  return (
    <>
      <Heading name="Trucking company">Trucking company</Heading>
      <p className="lead">Send a bill or a reply as the trucking company. It is a real email, and the agent handles it by itself.</p>
      <div className="demobar card pad" role="status">
        {doing ? <p className="working"><Spinner />Agent: {describeDoing(doing)}…</p>
          : phase === 'WAITING' ? <p className="working"><Spinner />Email sent. Waiting for it to reach the agent…</p>
            : <p>{phase === 'FINISHED' ? 'The agent has finished its check.' : 'The agent is waiting for an email.'}</p>}
        <a className="btn" href="/bills" target="freight-agent"><ExternalLink />Open the agent’s app</a>
      </div>
      <Screen loaded={loaded} missing="The demo page is turned off.">
        {({ gmail, bills, replies }) => (gmail.status !== 'CONNECTED'
          ? (
            <section className="card pad">
              <h2>Connect the trucking company’s Gmail</h2>
              <p>Choose the test trucking account, not the agent’s account.</p>
              <div className="acts"><button className="btn main" disabled={busy} onClick={() => void connect()}>{gmail.status === 'RECONNECT' ? 'Connect again' : 'Connect'}</button></div>
            </section>
          )
          : (
            <div className="sides">
              <section className="group">
                <h2>1. Send a bill</h2>
                <div className="card kinds">{grouped(billGroups(bills))}</div>
              </section>
              <section className="group">
                <h2>2. Approve in the agent’s app, then reply here</h2>
                {replies.length === 0 && <p className="card pad">Nothing to reply to yet. The agent’s emails show here after you approve them in its app.</p>}
                {replies.map(({ issueId, title, received, choices }) => (
                  <details className="card demo" key={issueId} open={replies.length === 1}>
                    <summary>{issueId}, {title}</summary>
                    {received && <><p><b>{received.subject}</b></p><blockquote>{received.body}</blockquote></>}
                    <h3>Reply with</h3>
                    {grouped(replyGroups(choices), issueId)}
                  </details>
                ))}
              </section>
              <section className="group">
                <h2>Start over</h2>
                <div className="card pad">
                  <p>{asking
                    ? 'Delete all of the agent’s bills, emails and history? This cannot be undone. Loads, prices, settings and Gmail connections stay.'
                    : 'Clears the agent’s app, so you can send the same bills again. Do this before each recording.'}</p>
                  <div className="acts">
                    {asking ? (
                      <>
                        <button className="btn danger" disabled={busy} onClick={() => void startOver()}><Trash2 />{sending === 'START_OVER' ? 'Deleting…' : 'Yes, delete and start over'}</button>
                        <button className="btn" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
                      </>
                    ) : <button className="btn" disabled={busy} onClick={() => setAsking(true)}><RotateCcw />Start over</button>}
                  </div>
                </div>
              </section>
            </div>
          ))}
      </Screen>
    </>
  );
}
