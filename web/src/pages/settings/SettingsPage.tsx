import { useCallback } from 'react';
import { CircleCheck, ExternalLink } from 'lucide-react';
import type { Api } from '../../api/client';
import { Heading } from '../../components/Heading';
import { Screen } from '../../components/Screen';
import { useAction } from '../../hooks/use-action';
import { useLoaded } from '../../hooks/use-loaded';
import { Limit } from './components/Limit';
import { Switch } from './components/Switch';

export function SettingsPage({ api, say, go = (url) => window.location.assign(url) }: {
  api: Api; say: (text: string) => void; go?: (url: string) => void;
}) {
  const loaded = useLoaded(useCallback(async () => {
    const [settings, status] = await Promise.all([api.settings(), api.status()]);
    return { settings, gmail: status.gmail, demo: status.demo };
  }, [api]));
  const { busy, run } = useAction();

  const change = (part: Parameters<Api['changeSettings']>[0], done: string) => run(async () => {
    try {
      const settings = await api.changeSettings(part);
      if (loaded.data) loaded.replace({ ...loaded.data, settings: { ...loaded.data.settings, ...settings } });
      say(done);
    } catch {
      say('This was not saved. Try again');
    }
  });
  const connect = () => run(async () => {
    try {
      go((await api.connectGmail()).url);
    } catch {
      say('Gmail could not be opened. Try again');
    }
  });

  return (
    <>
      <Heading name="Settings">Settings</Heading>
      <Screen loaded={loaded}>
        {({ settings, gmail, demo }) => (
          <>
            <section className="group">
              <h2>What the agent may do</h2>
              <div className="card pad rows">
                <div className="row">
                  <div><b>Send routine emails without asking</b><p>{settings.paused && settings.automaticSending
                    ? 'Off while the agent is paused. It turns on again when you end the pause.'
                    : 'Reminders, proof requests and small disputes. When off, you approve every email.'}</p>
                    {settings.emailsDecided > 0 && <p>So far, people changed or rejected {settings.emailsChanged} of {settings.emailsDecided} emails.</p>}</div>
                  <Switch name="Send routine emails without asking" on={settings.automaticSending && !settings.paused} busy={busy || settings.paused}
                    change={() => void change({ automaticSending: !settings.automaticSending }, settings.automaticSending ? 'You approve every email' : 'Routine emails go out without asking')} />
                </div>
                <div className="row">
                  <div><label htmlFor="limit"><b>Always ask me above</b></label><p id="limit-help">Applies to the amount in dispute.</p></div>
                  <Limit cents={settings.limitCents} busy={busy} save={(limitCents) => void change({ limitCents }, 'Limit saved')} />
                </div>
                <div className="row">
                  <div><b>Pause the agent</b><p>Stops all emails. It still reads and checks bills.</p></div>
                  <Switch name="Pause the agent" on={settings.paused} busy={busy} change={() => void change({ paused: !settings.paused }, settings.paused ? 'The agent is working again' : 'The agent is paused')} />
                </div>
              </div>
            </section>
            <section className="group">
              <h2>Connections</h2>
              <div className="card pad rows">
                <div className="row">
                  <div><b>Gmail</b><p>{gmail.address ?? 'The inbox where trucking companies send bills'}</p></div>
                  {gmail.status === 'CONNECTED' ? <span className="green file"><CircleCheck />Connected</span>
                    : <button className="btn main" disabled={busy} onClick={() => void connect()}>{gmail.status === 'RECONNECT' ? 'Connect again' : 'Connect'}</button>}
                </div>
                {demo && (
                  <div className="row">
                    <div><b>Trucking company</b><p>For the demo: send its bills and replies</p></div>
                    <a className="btn" href="/demo" target="freight-demo"><ExternalLink />Open</a>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </Screen>
    </>
  );
}
