import { useState } from 'react';
import { Heading } from '../../components/Heading';
import { Mark } from '../../components/Mark';
import { useAction } from '../../hooks/use-action';
import type { SignIn } from '../../lib/sign-in';

export function SignInPage({ signIn }: { signIn: SignIn }) {
  const { busy, run } = useAction();
  const [problem, setProblem] = useState('');
  const open = () => run(async () => {
    setProblem('');
    try {
      await signIn.open();
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      setProblem(code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow it, then try again.' : 'The sign-in did not work. Try again.');
    }
  });
  return (
    <main className="welcome">
      <Mark />
      <Heading name="Sign in">Freight Bill Auditor</Heading>
      <p className="soft">Checks trucking bills against what you agreed, and gets mistakes fixed.</p>
      <button className="btn main" disabled={busy} onClick={() => void open()}>{busy ? 'Opening Google…' : 'Sign in with Google'}</button>
      {problem && <p className="red" role="alert">{problem}</p>}
    </main>
  );
}
