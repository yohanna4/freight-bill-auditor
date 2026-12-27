import { act, cleanup, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answers, calls, json, open } from '../../test/app';
import { loadSignIn } from '../../test/demo-sign-in';
import { App } from './App';

describe('signing in', () => {
  it('asks for nothing before sign-in, then sends the token every time', async () => {
    render(<App signIn={await loadSignIn()} />);
    await screen.findByRole('button', { name: 'Sign in with Google' });
    expect(calls).toHaveLength(0);
    cleanup();
    await open();
    await screen.findByText('to review');
    expect(calls.every((call) => call.token === 'Bearer demo')).toBe(true);
  });
  it('explains it when the account is not allowed', async () => {
    answers['GET /api/issues'] = () => json({}, 401);
    await open();
    expect((await screen.findByRole('alert')).textContent).toMatch(/cannot open this app/);
  });
});

describe('links', () => {
  it('opens a bill and goes back without loading the page again', async () => {
    const user = await open();
    await user.click(await screen.findByRole('link', { name: /FB-104/ }));
    expect(window.location.pathname).toBe('/bills/FB-104');
    await user.click(await screen.findByRole('link', { name: 'Back to all bills' }));
    expect(window.location.pathname).toBe('/bills');
    expect(await screen.findByText('to review')).toBeTruthy();
  });
  it('follows the Back button of the browser', async () => {
    const user = await open();
    await user.click(await screen.findByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy();
    act(() => {
      window.history.replaceState(null, '', '/bills');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByText('to review')).toBeTruthy();
  });
  it.each([['/#/bills/FB-104', '/bills/FB-104'], ['/#/settings', '/settings'], ['/#//other.example', '/'], ['/#/', '/']])('turns the old link %s into %s', async (old, now) => {
    await open(old);
    expect(window.location.pathname).toBe(now);
  });
});

describe('your account', () => {
  it('shows who is signed in, closes with Escape, and signs out', async () => {
    const user = await open();
    const account = await screen.findByRole('button', { name: 'Your account: Demo User' });
    await user.click(account);
    expect(screen.getByText('demo@example.com')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('demo@example.com')).toBeNull();
    await user.click(account);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy();
  });
});
