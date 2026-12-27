import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answers, bill, json, open } from '../../../test/app';

const numbers = () => [...document.querySelectorAll('.tile')].map((tile) => tile.textContent);

describe('the dashboard', () => {
  it('is the first page, with the numbers and the bills that need a person', async () => {
    const user = await open('/');
    expect(await screen.findByText('Waiting for you')).toBeTruthy();
    expect(numbers()).toEqual(['To review1', 'In progress0', 'Done1', 'Saved$1,435.59']);
    await user.click(screen.getByRole('link', { name: /Pine Ridge Trucking.*\$90\.00 too little/ }));
    expect(window.location.pathname).toBe('/bills/FB-104');
  });
  it('shows only the first few bills, with a way to all of them', async () => {
    answers['GET /api/issues'] = () => json({ items: Array.from({ length: 6 }, (_, index) => ({ ...bill, id: `FB-${index}` })), savedCents: 0 });
    const user = await open('/');
    expect(within((await screen.findByText('Waiting for you')).closest('section')!).getAllByRole('listitem')).toHaveLength(4);
    await user.click(screen.getByRole('link', { name: 'Review all' }));
    expect(await screen.findByRole('heading', { name: 'Review queue' })).toBeTruthy();
  });
  it('says when nothing needs a person, and what the agent is doing', async () => {
    const doing = { step: 'READING', subject: 'Bill 88213', position: 1, of: 1 };
    answers['GET /api/issues'] = () => json({ items: [], savedCents: 0 });
    answers['GET /api/progress'] = () => json({ doing });
    await open('/');
    expect(await screen.findByText('Nothing needs you right now.')).toBeTruthy();
    expect(await screen.findByText('Reading “Bill 88213”…')).toBeTruthy();
  });
});

describe('the menu', () => {
  it('marks the page you are on, also inside a bill', async () => {
    const user = await open('/');
    const here = () => within(screen.getByRole('navigation', { name: 'Pages' })).getAllByRole('link').filter((link) => link.getAttribute('aria-current')).map((link) => link.textContent);
    expect(here()).toEqual(['Dashboard']);
    await user.click(screen.getByRole('link', { name: 'Review' }));
    expect(here()).toEqual(['Review']);
    await user.click(await screen.findByRole('link', { name: /FB-104/ }));
    expect(here()).toEqual(['Review']);
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    expect(here()).toEqual(['Settings']);
  });
});
