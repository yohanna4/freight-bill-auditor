import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answers, bill, calls, count, json, open, setWindow } from '../../../test/app';

describe('all bills', () => {
  it('shows groups and savings', async () => {
    await open();
    await screen.findByText('$1,435.59');
    expect([...document.querySelectorAll('.numbers p')].map((number) => number.textContent)).toEqual(['1 to review', '$1,435.59 saved']);
    expect(within(screen.getByRole('region', { name: 'In progress' })).getByText('All clear')).toBeTruthy();
    expect(document.title).toBe('(1) Review queue - Freight Bill Auditor');
  });
  it('names the job on each card, and shows every stack in a wide window', async () => {
    answers['GET /api/issues'] = () => json({ items: [bill, { ...bill, id: 'FB-105', task: 'APPROVE' }, { ...bill, id: 'FB-106', group: 'AGENT', task: null }], savedCents: 0 });
    await open();
    expect(within(await screen.findByRole('region', { name: 'Approve email' })).getByRole('link', { name: /FB-105.*Review and send/ })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Decide' })).getByRole('link', { name: /FB-104.*\$90\.00 too little.*Choose action/ })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'In progress' })).getByRole('link', { name: /FB-106/ })).toBeTruthy();
  });
  it('shows one stack at a time in a small window', async () => {
    setWindow('SMALL');
    const user = await open();
    expect(await screen.findByText(bill.carrierName)).toBeTruthy();
    expect(screen.queryByText('Second bill stopped')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Done/ }));
    expect(screen.getByText('Second bill stopped')).toBeTruthy();
    expect(screen.queryByText('Wrong amount: Trip price')).toBeNull();
  });
  it('shows an error with a way to try again', async () => {
    answers['GET /api/status'] = () => json({}, 500);
    const user = await open();
    const working = () => json({ gmail: { status: 'RECONNECT', address: 'a@example.com' }, lastCheckAt: null, lastErrors: ['GMAIL_RECONNECT'], emailsWaitingToBeRead: 1, oldestWaitingAt: null, demo: false, doing: null, lastRead: 0, nextToRead: 'Bill' });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    answers['GET /api/status'] = working;
    await user.click(retry);
    expect(await screen.findByText(/Gmail access has ended/)).toBeTruthy();
  });
  it('starts one check for a double click', async () => {
    let finish!: (response: Response) => void;
    answers['POST /api/check-now'] = () => {
      answers['GET /api/progress'] = () => json({ doing: { step: 'READING', subject: 'Bill for load 4821', position: 1, of: 2 } });
      return new Promise((resolve) => { finish = resolve; });
    };
    const user = await open();
    await user.dblClick(await screen.findByRole('button', { name: 'Check now' }));
    expect(count('POST /api/check-now')).toBe(1);
    expect(await screen.findByText('Reading “Bill for load 4821” (1 of 2)…')).toBeTruthy();
    expect(document.querySelector('.spin')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
    answers['GET /api/progress'] = () => json({ doing: null });
    finish(json({ emailsSaved: 0, emailsRead: 0, moreToDo: false, errors: [] }));
    expect(await screen.findByText('No new emails')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Check now' }, { timeout: 3000 })).toBeTruthy();
    expect(document.querySelector('.spin')).toBeNull();
  });
});

describe('what the agent is doing', () => {
  it('shows a check someone else started, and refreshes when it ends', async () => {
    const usual = answers['GET /api/status']!;
    const doing = { step: 'GETTING_PRICES', subject: null, position: null, of: null };
    answers['GET /api/status'] = async () => json({ ...(await (await usual()).json()), doing });
    answers['GET /api/progress'] = () => json({ doing });
    await open();
    expect(await screen.findByText('Getting the latest diesel prices…')).toBeTruthy();
    answers['GET /api/status'] = usual;
    answers['GET /api/progress'] = () => json({ doing: null });
    expect(await screen.findByRole('button', { name: 'Check now' }, { timeout: 4000 })).toBeTruthy();
  });
});

describe('a check that started by itself', () => {
  it('shows on the bills list, which then updates', async () => {
    answers['GET /api/progress'] = () => json({ doing: { step: 'READING', subject: 'Bill 88213', position: 1, of: 1 } });
    await open('');
    expect(await screen.findByText(/Reading “Bill 88213”/)).toBeTruthy();
    answers['GET /api/issues'] = () => json({ items: [{ ...bill, carrierName: 'A new bill' }], savedCents: 0 });
    answers['GET /api/progress'] = () => json({ doing: null });
    expect(await screen.findByText('A new bill', undefined, { timeout: 3000 })).toBeTruthy();
  });
});

describe('an email the agent could not place', () => {
  it('can be linked to a bill', async () => {
    const email = { id: 'm1', from: 'a@example.com', subject: 'Hello', receivedAt: bill.updatedAt, reviewReason: 'NOT_A_BILL', attachments: [], canBeAbout: [{ id: 'FB-104', title: 'Too little' }] };
    answers['GET /api/emails/review'] = () => json([email]);
    answers['POST /api/emails/m1/link'] = () => json({ ok: true });
    const user = await open();
    await user.selectOptions(await screen.findByRole('combobox'), 'FB-104');
    await user.click(screen.getByRole('button', { name: 'Link' }));
    expect(await screen.findByText('Linked to FB-104. The agent reads it at the next check')).toBeTruthy();
    expect(calls.find((call) => call.key === 'POST /api/emails/m1/link')?.body).toEqual({ issueId: 'FB-104' });
  });
});
