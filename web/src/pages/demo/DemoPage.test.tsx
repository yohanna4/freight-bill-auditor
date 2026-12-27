import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, calls, json, open } from '../../../test/app';

describe('the demo page', () => {
  const choices = {
    gmail: { status: 'CONNECTED', address: 't@example.com' }, bills: [{ id: 'main', title: 'Bill for load 4821', subject: 'Bill 88213', body: 'Please pay this bill.', files: ['bill.pdf'] }],
    replies: [{ issueId: 'FB-108', title: 'Too much', received: { subject: 'About bill 88213', body: 'Please correct the fuel.' }, choices: [{ id: 'agree', title: 'Agree', subject: null, body: 'We agree.', files: [] }] }],
  };
  beforeEach(() => window.history.replaceState(null, '', '/demo'));
  afterEach(() => window.history.replaceState(null, '', '/'));
  it('sends one prepared bill or reply, once, and shows the agent starting by itself', async () => {
    answers['GET /api/demo'] = () => json(choices);
    answers['POST /api/demo/send'] = () => new Promise((done) => setTimeout(() => done(json({ ok: true })), 100));
    answers['GET /api/progress'] = () => json({ doing: null });
    const user = await open('');
    expect(await screen.findByText('Please correct the fuel.')).toBeTruthy();
    await user.dblClick(await screen.findByRole('button', { name: 'Send: Bill for load 4821' }));
    expect(await screen.findByText(/Waiting for it to reach the agent/)).toBeTruthy();
    answers['GET /api/progress'] = () => json({ doing: { step: 'READING', subject: 'Bill 88213', position: 1, of: 1 } });
    expect(await screen.findByText(/Agent: Reading “Bill 88213”/, undefined, { timeout: 3000 })).toBeTruthy();
    answers['GET /api/progress'] = () => json({ doing: null });
    expect(await screen.findByText('The agent has finished its check.', undefined, { timeout: 3000 })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Send: Agree' }));
    await vi.waitFor(() => expect(calls.filter((call) => call.key === 'POST /api/demo/send').map((call) => call.body)).toEqual([{ id: 'main' }, { id: 'agree', issueId: 'FB-108' }]));
  });
  it('starts over only after a clear yes, and says when the agent is busy', async () => {
    answers['GET /api/demo'] = () => json(choices);
    answers['POST /api/demo/start-over'] = () => json({}, 409);
    const user = await open('');
    const count = () => calls.filter((call) => call.key === 'POST /api/demo/start-over').length;
    await user.click(await screen.findByRole('button', { name: 'Start over' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(count()).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Yes, delete and start over' }));
    expect(await screen.findByText('The agent is still working. Try again in a moment')).toBeTruthy();
    answers['POST /api/demo/start-over'] = () => json({ ok: true });
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    await user.dblClick(screen.getByRole('button', { name: 'Yes, delete and start over' }));
    expect(await screen.findByText(/Everything is cleared/)).toBeTruthy();
    expect(count()).toBe(2);
  });
  it('asks to connect first, and says when it is off', async () => {
    answers['GET /api/demo'] = () => json({ ...choices, gmail: { status: 'NOT_CONNECTED', address: null } });
    await open('');
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeTruthy();
    expect(screen.queryByText('1. Send a bill')).toBeNull();
  });
});
