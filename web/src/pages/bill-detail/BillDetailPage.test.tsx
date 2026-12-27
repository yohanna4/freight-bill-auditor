import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { answers, bill, calls, count, json, open } from '../../../test/app';
import type { IssueDetail } from '../../api/types';

describe('one bill', () => {
  it('asks for confirmation, then saves the version that was shown', async () => {
    const user = await open('/bills/FB-104');
    answers['POST /api/issues/FB-104/answer'] = () => json({ ...bill, version: 5, state: 'OK_TO_PAY', group: 'DONE', choices: [] });
    await user.click(await screen.findByRole('button', { name: 'Pay the billed $1,291.79' }));
    expect(count('POST /api/issues/FB-104/answer')).toBe(0);
    await user.dblClick(screen.getByRole('button', { name: 'Yes, mark OK to pay' }));
    await waitFor(() => expect(screen.queryByText('What now?')).toBeNull());
    expect(calls.filter((call) => call.key.startsWith('POST')).map((call) => call.body)).toEqual([{ version: 3, choice: 'PAY_BILLED' }]);
    await screen.findByText('Marked OK to pay');
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    await waitFor(() => expect(screen.queryByText('Marked OK to pay')).toBeNull());
  });
  it('shows the new details when the bill changed in the meantime', async () => {
    const user = await open('/bills/FB-104');
    answers['POST /api/issues/FB-104/answer'] = () => json({}, 409);
    await user.click(await screen.findByRole('button', { name: 'Pay the agreed $1,381.79' }));
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, version: 4, title: 'New title' });
    await user.click(screen.getByRole('button', { name: 'Yes, mark OK to pay' }));
    expect(await screen.findByText('New title')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/changed while you were looking/);
  });
  it('shows text from an email as text, never as a page', async () => {
    const email = { id: 'e', from: 'x@example.com', subject: 'Hi', at: bill.updatedAt, direction: 'IN' as const, attachments: [], bodyText: '<img src=x onerror=alert(1)>' };
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, emails: [email] });
    await open('/bills/FB-104');
    expect(await screen.findAllByText('<img src=x onerror=alert(1)>')).toHaveLength(1);
    expect(document.querySelector('img')).toBeNull();
  });
  it('names the tab and moves the focus to the new heading', async () => {
    const user = await open();
    await user.click(await screen.findByText(bill.about));
    const heading = await screen.findByRole('heading', { level: 1, name: bill.title });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.title).toBe('FB-104 - Freight Bill Auditor');
  });
  it('says whose turn it is, and marks the step it is on', async () => {
    await open('/bills/FB-104');
    await screen.findByText('What now?');
    expect(document.querySelector('[aria-current=step]')!.textContent).toBe('You decideYou, now');
  });
  it('shows the latest diesel price beside the one this bill uses', async () => {
    await open('/bills/FB-104');
    expect(await screen.findByText('$4.786 a gallon')).toBeTruthy();
    expect(screen.getByText('$5.015 a gallon')).toBeTruthy();
    expect(screen.getByText('This bill uses the price at pickup, not the latest one.')).toBeTruthy();
  });
  it('shows only the latest diesel price when the bill could not be compared', async () => {
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, fuel: { ...bill.fuel, used: null } });
    await open('/bills/FB-104');
    expect(await screen.findByText('$4.786 a gallon')).toBeTruthy();
    expect(screen.queryByText('Price at pickup')).toBeNull();
  });
  it('says why in short, with every charge one click away', async () => {
    await open('/bills/FB-104');
    await screen.findByRole('heading', { name: 'Why' });
    expect([...document.querySelectorAll('.reason')].map((reason) => reason.textContent)).toEqual(['Trip price Too littleThis is not the amount you agreed.']);
    const all = screen.getByText('All charges and diesel prices').closest('details')!;
    expect(all.open).toBe(false);
    expect(all.querySelector('tbody')!.textContent).toBe('Trip price$1,210.00$1,120.00');
    expect(all.querySelector('tfoot')!.textContent).toBe('Total$1,381.79$1,291.79');
  });
  it('tells the story in order, and opens their last reply when a person must decide', async () => {
    const email = (id: string, direction: 'IN' | 'OUT', at: string) => ({ id, from: 'x@example.com', subject: id, at, direction, attachments: [], bodyText: `Text ${id}` });
    answers['GET /api/issues/FB-104'] = () => json({
      ...bill, history: [{ at: '2026-12-26T09:30:00Z', by: 'Sam', what: 'Approved the email' }],
      emails: [email('reply', 'IN', '2026-12-26T11:00:00Z'), email('bill', 'IN', '2026-12-26T09:00:00Z'), email('ours', 'OUT', '2026-12-26T10:00:00Z')],
    });
    await open('/bills/FB-104');
    await screen.findByText('Text reply');
    const entries = [...document.querySelectorAll('.activity > li')];
    expect(entries.map((entry) => entry.textContent)).toEqual([expect.stringContaining('Email received: bill'), expect.stringContaining('Approved the emailSam'), expect.stringContaining('Email sent: ours'), expect.stringContaining('Email received: reply')]);
    expect(entries.map((entry) => entry.querySelector('details')?.open)).toEqual([false, undefined, false, true]);
  });
  it('does not say the title again below it', async () => {
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, title: 'The charges do not add up', why: ['The charges do not add up. Open the original email.'] });
    await open('/bills/FB-104');
    await screen.findByText('What now?');
    expect(document.querySelector('.reason')!.textContent).toBe('Open the original email.');
  });
  it('says how far off each charge is, and the diesel price when fuel is wrong', async () => {
    const fuel = { name: 'Fuel', agreedCents: 23622, billedCents: 25978, differenceCents: 2356, reason: 'They used the previous week\'s diesel price.' };
    const fee = { name: 'Unloading fee', agreedCents: null, billedCents: 7500, differenceCents: 7500, reason: 'No record that you agreed to this fee.' };
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, title: 'The bill is $98.56 too much', charges: [fuel, fee] });
    await open('/bills/FB-104');
    await screen.findByText('What now?');
    expect([...document.querySelectorAll('.reason')].map((reason) => reason.textContent)).toEqual([
      'Fuel $23.56 too muchThey used the previous week\'s diesel price. Diesel was $5.015 a gallon at pickup.',
      'Unloading fee $75.00 not agreedNo record that you agreed to this fee.',
    ]);
  });
  it('says what a finished bill saved', async () => {
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, group: 'DONE', state: 'OK_TO_PAY', task: null, choices: [], savedCents: 9856 });
    await open('/bills/FB-104');
    expect((await screen.findByText('Saved $98.56')).parentElement!.textContent).toBe('Saved $98.56 on this bill');
  });
  it('says when a bill does not exist', async () => {
    await open('/bills/FB-999');
    expect(await screen.findByText('This bill was not found.')).toBeTruthy();
  });
});

describe('opening the bill', () => {
  const email = (id: string, at: string) => ({ id, from: 'x@example.com', subject: `Subject ${id}`, at, direction: 'IN' as const, attachments: [{ filename: `${id}-a.pdf`, readable: true, kind: 'BILL' as const }, { filename: `${id}-b.pdf`, readable: true, kind: 'BILL' as const }], bodyText: `Text ${id}` });
  const FILE = 'GET /api/issues/FB-104/emails/first/files/1';
  const show = async (source: IssueDetail['source']) => {
    answers['GET /api/issues/FB-104'] = () => json({ ...bill, source, emails: [email('later', '2026-12-26T11:00:00Z'), email('first', '2026-12-26T09:00:00Z')] });
    const user = await open('/bills/FB-104');
    await screen.findByRole('heading', { name: 'Why' });
    return user;
  };
  const start = () => show({ emailId: 'first', file: { number: 1, filename: 'first-b.pdf' }, several: false });
  const tab = () => ({ location: { href: '' }, close: vi.fn() });
  const buttons = () => [...document.querySelectorAll('.why > .opens .btn')] as HTMLElement[];
  const names = () => buttons().map((button) => button.textContent);

  it('shows one button, and names the bill when the email has several', async () => {
    await start();
    expect(names()).toEqual(['Open their bill']);
  });
  it('names the bill when the email has several', async () => {
    await show({ emailId: 'first', file: { number: 1, filename: 'first-b.pdf' }, several: true });
    expect(names()).toEqual(['Open bill 20558']);
  });
  it('opens the email itself when the bill was typed in it', async () => {
    const user = await show({ emailId: 'later', file: null, several: false });
    expect(names()).toEqual(['Read their email']);
    await user.click(buttons()[0]!);
    expect((document.querySelector('.history') as HTMLDetailsElement).open).toBe(true);
    expect((document.getElementById('email-later') as HTMLDetailsElement).open).toBe(true);
    expect((document.getElementById('email-first') as HTMLDetailsElement).open).toBe(false);
  });
  it('shows the file names, and guesses nothing, when no bill could be read', async () => {
    await show(null);
    expect(names()).toEqual(['first-a.pdf', 'first-b.pdf']);
  });
  it('opens the original file in a new tab, once, with the sign-in', async () => {
    const opened = tab();
    const openTab = vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:the-file' }));
    let arrive = () => undefined as void;
    answers[FILE] = () => new Promise((resolve) => { arrive = () => resolve(new Response('%PDF-')); });
    const user = await start();
    await user.dblClick(buttons()[0]!);
    await waitFor(() => expect(count(FILE)).toBe(1));
    arrive();
    await waitFor(() => expect(opened.location.href).toBe('blob:the-file'));
    expect(openTab).toHaveBeenCalledTimes(1);
    expect(calls.filter(({ key }) => key === FILE).map(({ token }) => token)).toEqual([expect.stringMatching(/^Bearer ./)]);
    openTab.mockRestore();
  });
  it('closes the tab and says why when the file cannot be opened', async () => {
    const opened = tab();
    const openTab = vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window);
    answers[FILE] = () => json({}, 415);
    const user = await start();
    await user.click(buttons()[0]!);
    expect(await screen.findByText('This type of file only opens in Gmail')).toBeTruthy();
    expect(opened.close).toHaveBeenCalled();
    openTab.mockRestore();
  });
});

describe('an email that needs approval', () => {
  const waiting: IssueDetail = {
    ...bill, state: 'EMAIL_READY', choices: [], next: 'Email ready',
    draft: { kind: 'DISPUTE', to: 'truck@example.com', subject: 'Re: Bill', body: 'Please fix it.', needsApproval: true, approvedBy: null },
  };
  const APPROVE = 'POST /api/issues/FB-104/approve';
  const start = async () => {
    answers['GET /api/issues/FB-104'] = () => json(waiting);
    const user = await open('/bills/FB-104');
    await screen.findByText('Please fix it.');
    return user;
  };
  it('sends the version on the screen, once', async () => {
    const user = await start();
    answers[APPROVE] = () => json({ ...waiting, version: 5, state: 'WAITING_FOR_REPLY', draft: null });
    await user.dblClick(screen.getByRole('button', { name: 'Approve and send' }));
    expect(await screen.findByText('Email sent')).toBeTruthy();
    expect(calls.filter((call) => call.key === APPROVE).map((call) => call.body)).toEqual([{ version: 3 }]);
  });
  it('sends the edited text, and not an empty one', async () => {
    const user = await start();
    answers[APPROVE] = () => json({ ...waiting, version: 4, draft: { ...waiting.draft!, needsApproval: false, approvedBy: 'Owner' } });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const box = screen.getByLabelText('Email text');
    await user.clear(box);
    expect((screen.getByRole('button', { name: 'Approve and send' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(box, 'My text');
    await user.click(screen.getByRole('button', { name: 'Approve and send' }));
    expect(await screen.findByText('Approved. It goes out at the next check')).toBeTruthy();
    expect(calls.find((call) => call.key === APPROVE)?.body).toEqual({ version: 3, text: 'My text' });
  });
  it('keeps the text but blocks sending when the bill changes during editing', async () => {
    const user = await start();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Email text'), ' Mine');
    answers['GET /api/issues/FB-104'] = () => json({ ...waiting, version: 4 });
    document.dispatchEvent(new Event('visibilitychange'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/changed while you were editing/);
    expect((screen.getByLabelText('Email text') as HTMLTextAreaElement).value).toBe('Please fix it. Mine');
    expect((screen.getByRole('button', { name: 'Approve and send' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('asks before rejecting', async () => {
    const user = await start();
    answers['POST /api/issues/FB-104/reject'] = () => json({ ...waiting, version: 4, state: 'NEEDS_PERSON', draft: null, choices: ['WRITE_EMAIL', 'PAY_AGREED', 'PAY_BILLED'] });
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(count('POST /api/issues/FB-104/reject')).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Yes, reject it' }));
    expect(await screen.findByRole('button', { name: 'Write them an email' })).toBeTruthy();
  });
});

describe('a question about the agreement', () => {
  it('shows their words and document, and saves the answer once', async () => {
    const asked: IssueDetail = {
      ...bill, choices: ['AGREED', 'NOT_AGREED'],
      question: { text: 'Did you agree to this $75.00 charge for "Unloading fee"?', quote: 'You agreed.', evidence: [{ filename: 'receipt.pdf', text: 'Paid $75.00', emailId: 'e2', number: 0 }, { filename: 'photo.jpg', text: null, emailId: 'e2', number: 1 }] },
    };
    answers['GET /api/issues/FB-104'] = () => json(asked);
    answers['POST /api/issues/FB-104/answer'] = () => json({ ...bill, version: 5, state: 'OK_TO_PAY', choices: [] });
    const user = await open('/bills/FB-104');
    expect(await screen.findByText('You agreed.')).toBeTruthy();
    expect(screen.getByText('Paid $75.00')).toBeTruthy();
    expect(screen.getByText(/picture or scan/)).toBeTruthy();
    expect(screen.queryByText('What now?')).toBeNull();
    await user.dblClick(screen.getByRole('button', { name: 'Yes, we agreed' }));
    expect(await screen.findByText('Saved. The bill is OK to pay')).toBeTruthy();
    expect(calls.filter((call) => call.key === 'POST /api/issues/FB-104/answer').map((call) => call.body)).toEqual([{ version: 3, choice: 'AGREED' }]);
  });
});

describe('a bill the agent goes on with', () => {
  const mine = { ...bill, group: 'AGENT', task: null, state: 'EMAIL_READY', choices: [], next: 'Next: ask them for a corrected bill' };

  it('shows the loader only while a check runs, then the result', async () => {
    let finish = () => undefined as void;
    answers['GET /api/issues/FB-104'] = () => json(mine);
    answers['POST /api/check-now'] = () => new Promise((resolve) => { finish = () => resolve(json({ emailsRead: 0, errors: [] })); });
    const user = await open('/bills/FB-104');
    expect(await screen.findByText('The agent does this at the next check')).toBeTruthy();
    expect(document.querySelector('.turn .spin')).toBeNull();
    await user.dblClick(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText(/The agent is working/)).toBeTruthy();
    expect(document.querySelector('.turn .spin')).toBeTruthy();
    answers['GET /api/issues/FB-104'] = () => json(bill);
    finish();
    expect(await screen.findByText('What now?')).toBeTruthy();
    expect(count('POST /api/check-now')).toBe(1);
  });
  it('says when it waits for the trucking company', async () => {
    answers['GET /api/issues/FB-104'] = () => json({ ...mine, state: 'WAITING_FOR_REPLY' });
    await open('/bills/FB-104');
    expect(await screen.findByText('Waiting for the trucking company')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });
});

describe('a load without an agreed price', () => {
  it('asks for it, checks the form, and sends exact numbers once', async () => {
    const without = { ...bill, loadNumber: '5999', askPrice: { fees: [{ name: 'Unloading fee', amountCents: 7500 }] }, choices: ['PAY_BILLED'] };
    answers['GET /api/issues/FB-104'] = () => json(without);
    answers['POST /api/issues/FB-104/price'] = () => json({}, 400);
    const user = await open('/bills/FB-104');
    const save = await screen.findByRole('button', { name: 'Save and check the bill' });
    await user.click(save);
    expect(screen.getByLabelText(/Trip price/).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Choose one')).toBeTruthy();
    expect(count('POST /api/issues/FB-104/price')).toBe(0);

    await user.type(screen.getByLabelText(/Trip price/), '1,450.00');
    fireEvent.change(screen.getByLabelText(/Pickup date/), { target: { value: '2026-12-23T08:00' } });
    await user.click(screen.getByLabelText('Extra, by the diesel price'));
    await user.type(screen.getByLabelText(/Base diesel/), '2.50');
    await user.type(screen.getByLabelText(/Miles per gallon/), '6.5');
    await user.type(screen.getByLabelText(/Trip miles/), '620');
    await user.click(screen.getByLabelText('Unloading fee, $75.00'));
    await user.click(save);
    expect((await screen.findByRole('alert')).textContent).toMatch(/no diesel price/);

    answers['POST /api/issues/FB-104/price'] = () => json({ ...bill, group: 'DONE', state: 'OK_TO_PAY', task: null, choices: [] });
    await user.dblClick(save);
    expect(await screen.findByText('Saved. The bill is OK to pay')).toBeTruthy();
    expect(count('POST /api/issues/FB-104/price')).toBe(2);
    expect(calls.findLast(({ key }) => key.endsWith('/price'))!.body).toMatchObject({
      version: 3, tripPriceCents: 145000, pickupAt: expect.stringMatching(/^2026-12-23T08:00:00[+-]/),
      fuel: { basePriceMills: 2500, milesPerGallonTenths: 65, miles: 620 }, fees: [{ name: 'Unloading fee', amountCents: 7500 }],
    });
  });
});
