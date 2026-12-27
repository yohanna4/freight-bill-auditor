import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import type { IssueDetail } from '../src/api/types';
import { App } from '../src/app/App';
import { loadSignIn } from './demo-sign-in';

// Importing this file gives a test a fresh fake server before each test, and cleans up after it.
export const bill: IssueDetail = {
  id: 'FB-104', group: 'YOU', title: 'Pine Ridge Trucking charged $90.00 too little', carrierName: 'Pine Ridge Trucking', label: { text: '$90.00 too little', tone: 'AMBER' }, about: 'Wrong amount: Trip price', next: 'On hold until you decide', loadNumber: '4809',
  savedCents: 0, updatedAt: '2026-12-26T09:00:00Z', nextAction: null, daysWaiting: 0, question: null, askPrice: null, version: 3, state: 'NEEDS_PERSON', agreedCents: 138179, billedCents: 129179, differenceCents: -9000,
  why: [],
  steps: [{ name: 'Check the bill', by: 'AGENT', status: 'DONE' }, { name: 'You decide', by: 'YOU', status: 'NOW' }], task: 'DECIDE',
  charges: [{ name: 'Trip price', agreedCents: 121000, billedCents: 112000, differenceCents: -9000, reason: 'This is not the amount you agreed.' }], billNumber: '20558',
  choices: ['PAY_AGREED', 'PAY_BILLED'], draft: null, resolution: null,
  fuel: {
    latest: { priceMills: 4786, publishedAt: '2026-12-22T14:00:00Z' },
    used: { priceMills: 5015, publishedAt: '2026-12-15T14:00:00Z', ratePerMileMills: 419, miles: 520, amountCents: 21788 }, included: false,
  },
  source: null, history: [], emails: [],
};
/** What the fake server answers. A test changes the ones it needs. */
export let answers: Record<string, () => Response | Promise<Response>>;
export let calls: { key: string; body: unknown; token: string | null }[];
export const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

/** The test browser has no window size, so a test says which one it means. */
export const setWindow = (size: 'WIDE' | 'SMALL') =>
  vi.stubGlobal('matchMedia', () => ({ matches: size === 'WIDE', addEventListener: () => undefined, removeEventListener: () => undefined }));

beforeEach(() => {
  calls = [];
  answers = {
    'GET /api/issues': () => json({ items: [bill, { ...bill, id: 'FB-103', group: 'DONE', task: null, title: 'Billed twice', label: { text: 'Saved $1,435.59', tone: 'GREEN' }, about: 'Second bill stopped', savedCents: 143559 }], savedCents: 143559 }),
    'GET /api/issues/FB-104': () => json(bill),
    'GET /api/emails/review': () => json([]),
    'GET /api/status': () => json({ gmail: { status: 'CONNECTED', address: 'a@example.com' }, lastCheckAt: new Date().toISOString(), lastErrors: [], manyRejected: false, emailsWaitingToBeRead: 0, oldestWaitingAt: null, demo: false, doing: null, lastRead: 0, nextToRead: null }),
    'GET /api/settings': () => json({ limitCents: 20000, automaticSending: false, paused: false, emailsDecided: 0, emailsChanged: 0 }),
  };
  setWindow('WIDE');
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    const key = `${options.method} ${url}`;
    calls.push({ key, body: options.body ? JSON.parse(options.body as string) : undefined, token: new Headers(options.headers).get('authorization') });
    return answers[key]?.() ?? json({}, 404);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** Opens the whole app and signs in. */
export async function open(path = '/bills') {
  window.history.replaceState(null, '', path);
  const signIn = await loadSignIn();
  render(<App signIn={signIn} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
  return user;
}
export const count = (key: string) => calls.filter((call) => call.key === key).length;
