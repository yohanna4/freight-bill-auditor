import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApi } from '../api/client';
import { Link } from '../components/Link';
import { Loading } from '../components/Loading';
import { Menu } from '../components/Menu';
import { Mark } from '../components/Mark';
import { Profile } from '../components/Profile';
import { BillDetailPage } from '../pages/bill-detail/BillDetailPage';
import { BillListPage } from '../pages/bill-list/BillListPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { DemoPage } from '../pages/demo/DemoPage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import type { Person, SignIn } from '../lib/sign-in';
import { SignInPage } from '../pages/sign-in/SignInPage';
import { usePath } from '../hooks/use-path';

export function App({ signIn }: { signIn: SignIn }) {
  /** undefined until we know whether someone is signed in. */
  const [person, setPerson] = useState<Person | null | undefined>(undefined);
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const path = usePath();
  const api = useMemo(() => createApi(() => signIn.token()), [signIn]);
  useEffect(() => signIn.watch(setPerson), [signIn]);
  // A message about one bill must not stay on screen over another.
  useEffect(() => setMessage(''), [path]);

  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 4000);
  }, []);

  if (person === undefined) return <main><Loading /></main>;
  if (person === null) return <SignInPage signIn={signIn} />;

  const profile = <Profile person={person} signOut={() => void signIn.close()} />;
  if (path === '/demo') {
    return (
      <>
        <header className="top">
          <span className="brand"><Mark />Demo</span>
          {profile}
        </header>
        <main className="wide"><DemoPage api={api} say={say} /></main>
        <div className="toast" role="status">{message}</div>
      </>
    );
  }

  const billId = /^\/bills\/(FB-\d+)$/.exec(path)?.[1];
  const list = !billId && path.startsWith('/bills');
  return (
    <>
      <header className="top"><Link className="brand" href="/"><Mark />Freight Bill Auditor</Link>{profile}</header>
      <div className="shell">
        <Menu path={path} />
        <main className={billId ? 'mid' : list ? 'wide board' : path === '/settings' ? '' : 'wide'}>
          {billId ? <BillDetailPage key={billId} id={billId} api={api} say={say} />
            : list ? <BillListPage api={api} say={say} />
              : path === '/settings' ? <SettingsPage api={api} say={say} />
                : <DashboardPage api={api} />}
        </main>
      </div>
      <div className="toast" role="status">{message}</div>
    </>
  );
}
