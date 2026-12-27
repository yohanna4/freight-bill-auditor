import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answers, calls, json, open } from '../../../test/app';

describe('settings', () => {
  it('saves a new limit, and refuses text that is not an amount', async () => {
    const user = await open('/settings');
    answers['PATCH /api/settings'] = () => json({ limitCents: 5050, automaticSending: false, paused: false, emailsDecided: 0, emailsChanged: 0 });
    const input = await screen.findByLabelText('Always ask me above');
    await user.clear(input);
    await user.type(input, 'lots');
    const save = within(input.closest('form')!).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.clear(input);
    await user.type(input, '50.50');
    await user.click(save);
    await screen.findByText('Limit saved');
    expect(calls.at(-1)).toMatchObject({ key: 'PATCH /api/settings', body: { limitCents: 5050 } });
  });
  it('shows automatic sending as off during a pause, and on again after it', async () => {
    const saved = { limitCents: 20000, automaticSending: true, paused: true, emailsDecided: 0, emailsChanged: 0 };
    answers['GET /api/settings'] = () => json(saved);
    answers['PATCH /api/settings'] = () => json({ ...saved, paused: false });
    const user = await open('/settings');
    const automatic = await screen.findByRole('switch', { name: 'Send routine emails without asking' }) as HTMLButtonElement;
    expect([automatic.getAttribute('aria-checked'), automatic.disabled]).toEqual(['false', true]);
    expect(screen.getByText(/Off while the agent is paused/)).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: 'Pause the agent' }));
    await screen.findByText('The agent is working again');
    expect(calls.at(-1)).toMatchObject({ body: { paused: false } });
    expect([automatic.getAttribute('aria-checked'), automatic.disabled]).toEqual(['true', false]);
  });
  it('shows the old value when saving fails', async () => {
    const user = await open('/settings');
    answers['PATCH /api/settings'] = () => json({}, 500);
    const pause = await screen.findByRole('switch', { name: 'Pause the agent' });
    await user.click(pause);
    expect(await screen.findByText('This was not saved. Try again')).toBeTruthy();
    expect(pause.getAttribute('aria-checked')).toBe('false');
  });
});
