import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type Auth } from 'firebase/auth';

export interface Person {
  email: string;
  name: string;
}

export interface SignIn {
  /** Calls back with the person when signed in, and null when signed out. */
  watch(change: (person: Person | null) => void): () => void;
  open(): Promise<void>;
  close(): Promise<void>;
  token(): Promise<string | null>;
}

export async function loadSignIn(): Promise<SignIn> {
  const response = await fetch('/api/app-config');
  if (!response.ok) throw new Error('The server did not answer');
  const auth: Auth = getAuth(initializeApp(await response.json()));
  return {
    watch: (change) => onAuthStateChanged(auth, (user) => change(user?.email ? { email: user.email, name: user.displayName || user.email } : null)),
    open: async () => {
      const google = new GoogleAuthProvider();
      google.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, google);
    },
    close: () => signOut(auth),
    token: async () => (await auth.currentUser?.getIdToken()) ?? null,
  };
}
