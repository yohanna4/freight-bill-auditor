import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { loadSignIn } from './lib/sign-in';
import '@fontsource-variable/inter/wght.css';
import './styles/index.css';

const root = createRoot(document.getElementById('root')!);
try {
  const signIn = await loadSignIn();
  root.render(<StrictMode><App signIn={signIn} /></StrictMode>);
} catch {
  root.render(<p className="welcome" role="alert">The app could not start. Reload the page to try again.</p>);
}
