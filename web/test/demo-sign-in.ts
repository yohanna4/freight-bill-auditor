import type { Person, SignIn } from '../src/lib/sign-in';

const DEMO: Person = { email: 'demo@example.com', name: 'Demo User' };

/** Only used by "npm run demo". The demo server is the only one that accepts this. */
export async function loadSignIn(): Promise<SignIn> {
  let signedIn = false;
  let notify: (person: Person | null) => void = () => undefined;
  const set = async (value: boolean) => {
    signedIn = value;
    notify(value ? DEMO : null);
  };
  return {
    watch: (change) => {
      notify = change;
      change(signedIn ? DEMO : null);
      return () => undefined;
    },
    open: () => set(true),
    close: () => set(false),
    token: async () => (signedIn ? 'demo' : null),
  };
}
