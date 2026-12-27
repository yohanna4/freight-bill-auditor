import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { partlyAgree, replyFile } from '../samples/replies.js';
import { samples } from '../samples/samples.js';
import { BillsService } from '../src/bills/bills.service.js';
import { detail } from '../src/bills/view.js';
import { makeApp } from './app.js';
import { makeWorld, type World } from './world.js';

const JOB_SECRET = 'j'.repeat(40);
let app: INestApplication;
let base: string;
let world: World;

beforeAll(async () => {
  world = await makeWorld();
  world.gmail.addSample(samples[1]!);
  const people: Record<string, object> = {
    owner: { email: 'Owner@example.com', email_verified: true, name: 'Owner' },
    stranger: { email: 'stranger@example.com', email_verified: true },
    unverified: { email: 'owner@example.com', email_verified: false },
  };
  const verify = async (token: string) => people[token] ?? Promise.reject(new Error('bad token'));
  app = await makeApp(world, verify, { allowedEmails: ['owner@example.com'], jobSecret: JOB_SECRET, demoEmails: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});
afterAll(() => app.close());

const call = (method: string, path: string, token?: string, body?: unknown) =>
  fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe('the server', () => {
  it('answers the health check without a sign-in', async () => expect(await (await call('GET', '/api/health')).json()).toEqual({ ok: true }));

  it.each([
    ['GET', '/api/issues'], ['GET', '/api/issues/FB-101'], ['GET', '/api/issues/FB-101/emails/x/files/0'], ['GET', '/api/emails/review'], ['GET', '/api/status'],
    ['POST', '/api/check-now'], ['GET', '/api/settings'], ['GET', '/api/progress'], ['PATCH', '/api/settings'],
    ['POST', '/api/issues/FB-101/answer'], ['POST', '/api/issues/FB-101/approve'], ['POST', '/api/issues/FB-101/reject'], ['POST', '/api/emails/x/seen'], ['POST', '/api/emails/x/link'], ['GET', '/api/demo'], ['POST', '/api/demo/send'], ['POST', '/api/demo/connect'], ['POST', '/api/demo/start-over'], ['POST', '/api/gmail/connect'], ['POST', '/jobs/run'],
  ])('%s %s refuses everyone who is not allowed', async (method, path) => {
    for (const token of [undefined, 'wrong', 'stranger', 'unverified']) expect((await call(method, path, token)).status).toBe(401);
  });
  it('does not let a person use the job address, or the job secret open the app', async () => {
    expect((await call('POST', '/jobs/run', 'owner')).status).toBe(401);
    expect((await call('GET', '/api/issues', JOB_SECRET)).status).toBe(401);
  });
  it('runs a check, then shows the issue with its history', async () => {
    expect(await (await call('POST', '/jobs/run', JOB_SECRET)).json()).toMatchObject({ trigger: 'SCHEDULE', emailsRead: 1, errors: [] });
    expect(await (await call('GET', '/api/issues?state=OK_TO_PAY', 'owner')).json()).toMatchObject({ items: [{ id: 'FB-101', group: 'DONE' }], savedCents: 0 });
    expect(await (await call('GET', '/api/issues?state=STOPPED', 'owner')).json()).toEqual({ items: [], savedCents: 0 });
    const one = await (await call('GET', '/api/issues/FB-101', 'owner')).json();
    expect(one).toMatchObject({ title: 'Cedar Line Transport\'s bill is correct', agreedCents: 143559, billedCents: 143559, differenceCents: 0, choices: [], emails: [{ from: 'trucking.company@example.com' }] });
    expect(one.history).toHaveLength(3);
  });
  it('refuses unknown issues and states', async () => {
    expect((await call('GET', '/api/issues/FB-999', 'owner')).status).toBe(404);
    expect((await call('GET', '/api/issues/..%2Fsettings', 'owner')).status).toBe(404);
    expect((await call('GET', '/api/issues?state=PAID', 'owner')).status).toBe(400);
  });
  it('never sends the saved Gmail sign-in to the browser', async () => {
    expect(await (await call('GET', '/api/status', 'owner')).text()).not.toMatch(/token/i);
  });
  it('starts a Gmail sign-in, and refuses a made-up or old return', async () => {
    const { url } = await (await call('POST', '/api/gmail/connect', 'owner')).json();
    const state = new URL(url).searchParams.get('state')!;
    expect(state.length).toBeGreaterThan(40);
    expect(await (await call('GET', '/api/gmail/callback?code=x&state=made-up')).text()).toMatch(/expired/);
    world.clock.now = new Date(world.clock.now.getTime() + 11 * 60_000);
    expect(await (await call('GET', `/api/gmail/callback?code=x&state=${state}`)).text()).toMatch(/expired/);
    expect(await (await call('GET', '/api/gmail/callback?error=access_denied')).text()).toMatch(/not allowed/);
  });
  it('changes settings, and refuses anything unusual', async () => {
    expect(await (await call('GET', '/api/settings', 'owner')).json()).toMatchObject({ limitCents: 20000, automaticSending: false, paused: false });
    const changed = await call('PATCH', '/api/settings', 'owner', { limitCents: 5000 });
    expect(await changed.json()).toMatchObject({ limitCents: 5000, automaticSending: false, changedBy: 'Owner' });
    for (const bad of [{}, [], { limitCents: -1 }, { limitCents: 1.5 }, { limitCents: '5' }, { limitCents: 1e9 }, { paused: 'yes' }, { admin: true }, { paused: true, x: 1 }]) {
      expect((await call('PATCH', '/api/settings', 'owner', bad)).status).toBe(400);
    }
  });
  it('sends safety headers', async () => {
    const { headers } = await call('GET', '/api/health');
    expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('x-powered-by')).toBeNull();
  });
});

describe('a person decides about a held bill', () => {
  const hold = async () => {
    world.gmail.addSample(samples.find((sample) => sample.id.startsWith('04'))!);
    await world.checkAll();
    return (await (await call('GET', '/api/issues?state=NEEDS_PERSON', 'owner')).json()).items[0].id as string;
  };
  it('saves the choice with the name, once', async () => {
    const id = await hold();
    const before = await (await call('GET', `/api/issues/${id}`, 'owner')).json();
    expect(before).toMatchObject({ choices: ['WRITE_EMAIL', 'MORE_TIME', 'PAY_AGREED', 'PAY_BILLED'], differenceCents: -9000, charges: [{ reason: 'This is not the amount you agreed.' }, { reason: null }] });
    const answer = { version: before.version, choice: 'PAY_BILLED' };
    expect((await call('POST', `/api/issues/${id}/answer`, 'owner', { ...answer, version: before.version - 1 })).status).toBe(409);
    expect((await call('POST', `/api/issues/${id}/answer`, 'owner', { ...answer, choice: 'PAY_DOUBLE' })).status).toBe(400);
    const results = await Promise.all([1, 2].map(() => call('POST', `/api/issues/${id}/answer`, 'owner', answer)));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const after = await (await call('GET', `/api/issues/${id}`, 'owner')).json();
    expect(after).toMatchObject({ state: 'OK_TO_PAY', choices: [], resolution: { amountCents: 129179, by: 'Owner' } });
    expect(after.history.at(-1)).toMatchObject({ by: 'Owner', what: 'OK to pay' });
  });
  it('cannot clear a bill that is not on hold', async () => {
    const one = await (await call('GET', '/api/issues/FB-101', 'owner')).json();
    expect((await call('POST', '/api/issues/FB-101/answer', 'owner', { version: one.version, choice: 'PAY_BILLED' })).status).toBe(409);
  });
  it('lets a person mark an email as looked at', async () => {
    world.gmail.add('question', { body: 'When will you pay?' });
    await world.checkAll();
    expect(await (await call('GET', '/api/emails/review', 'owner')).json()).toMatchObject([{ id: 'question', reviewReason: 'NOT_A_BILL' }]);
    expect((await call('POST', '/api/emails/question/seen', 'owner')).status).toBe(200);
    expect(await (await call('GET', '/api/emails/review', 'owner')).json()).toEqual([]);
    expect((await call('POST', '/api/emails/question/seen', 'owner')).status).toBe(404);
  });
});

describe('the text and totals on the screens', () => {
  it('are right for all 20 samples', async () => {
    const all = await makeWorld();
    for (const sample of samples) all.gmail.addSample(sample);
    await all.checkAll();
    const view = async (id: string) => detail((await all.store.get('issues', id))!, await all.store.list('bills', { issueId: id }), await all.store.list('outbox', { issueId: id }), [], all.clock.now);
    const dispute = await view('FB-108');
    expect(dispute).toMatchObject({
      agreedCents: 168622, billedCents: 178478, differenceCents: 9856,
      why: [],
      charges: [
        { name: 'Trip price', agreedCents: 145000, billedCents: 145000, differenceCents: 0, reason: null },
        { name: 'Fuel', agreedCents: 23622, billedCents: 25978, differenceCents: 2356, reason: 'They used the previous week\'s diesel price.' },
        { name: 'Unloading fee', agreedCents: 0, billedCents: 7500, differenceCents: 7500, reason: 'No record that you agreed to this fee.' },
      ],
    });
    expect((await view('FB-103')).savedCents).toBe(143559);
    expect((await view('FB-109')).savedCents).toBe(12000);
    expect(await view('FB-113')).toMatchObject({ billedCents: null, choices: ['PAY_BILLED'] });
    for (const issue of await all.store.list('issues')) {
      const shown = await view(issue.id);
      expect([...shown.why, ...(shown.charges ?? []).flatMap(({ reason }) => reason ?? [])].join(' ').length).toBeGreaterThan(10);
      expect(shown.steps.filter((step) => step.status === 'NOW')).toHaveLength(shown.group === 'DONE' ? 0 : 1);
    }
  });
});

describe('what the agent is doing', () => {
  it('is told step by step, and is empty when nothing runs', async () => {
    const live = await makeWorld();
    live.gmail.addSample(samples[0]!);
    live.gmail.addSample(samples[1]!);
    const seen: unknown[] = [];
    const put = live.store.put.bind(live.store);
    live.store.put = async (collection, id, record) => {
      await put(collection, id, record);
      if (collection === 'runs') seen.push(await live.jobs.progress());
    };
    expect(await live.jobs.progress()).toBeNull();
    await live.check();
    const email = (step: string, index: number) => ({ step, subject: samples[index]!.subject, position: index + 1, of: 2 });
    const general = { subject: null, position: null, of: null };
    expect(seen).toEqual([
      { step: 'GETTING_EMAIL', ...general }, { step: 'GETTING_PRICES', ...general },
      email('READING', 0), email('COMPARING', 0), email('READING', 1), email('COMPARING', 1), { step: 'WRITING', ...general }, null,
    ]);
    expect(await live.jobs.progress()).toBeNull();
  });
  it('does not show a check that stopped long ago', async () => {
    const live = await makeWorld();
    await live.store.put('locks', 'check', { owner: 'old', expiresAt: '2026-12-26T11:00:00Z' });
    await live.store.put('runs', 'old', {
      startedAt: '', finishedAt: null, trigger: 'SCHEDULE', emailsSaved: 0, emailsRead: 0, issuesChecked: 0, moreToDo: false, errors: [],
      doing: { step: 'READING', emailId: 'x', position: 1, of: 1 },
    });
    expect(await live.jobs.progress()).toBeNull();
  });
});

describe('approving an email', () => {
  it('checks the request, sends once for a double click, and shows the sent email', async () => {
    world.gmail.addSample(samples.find(({ id }) => id.startsWith('08'))!);
    await world.checkAll();
    const issue = (await world.store.list('issues')).find(({ loadNumber }) => loadNumber === '4821')!;
    const path = `/api/issues/${issue.id}`;
    const sent = world.gmail.sent.length;
    for (const body of [{}, { version: 'x' }, { version: issue.version, text: ' ' }, { version: issue.version, text: 5 }, { version: issue.version, text: 'a'.repeat(5001) }]) {
      expect((await call('POST', `${path}/approve`, 'owner', body)).status).toBe(400);
    }
    expect((await call('POST', `${path}/reject`, 'owner', {})).status).toBe(400);
    for (const action of ['approve', 'reject']) {
      expect((await call('POST', `${path}/${action}`, 'owner', { version: issue.version - 1 })).status).toBe(409);
      expect((await call('POST', `/api/issues/FB-999/${action}`, 'owner', { version: 1 })).status).toBe(404);
    }
    expect(world.gmail.sent).toHaveLength(sent);

    const answers = await Promise.all([1, 2].map(() => call('POST', `${path}/approve`, 'owner', { version: issue.version })));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(world.gmail.sent).toHaveLength(sent + 1);
    const after = await (await call('GET', path, 'owner')).json();
    expect(after).toMatchObject({ state: 'WAITING_FOR_REPLY', draft: null, emails: [{ direction: 'IN' }, { direction: 'OUT' }] });
    expect(after.history.some(({ by, what }: { by: string; what: string }) => by === 'Owner' && what === 'Approved the email')).toBe(true);
    expect((await call('POST', `${path}/reject`, 'owner', { version: after.version })).status).toBe(409);
  });
});

describe('answering a question and linking an email', () => {
  it('shows the evidence, saves the answer and writes the next email', async () => {
    world.reader.replies = [{ points: partlyAgree.points }];
    const main = samples.find(({ id }) => id.startsWith('08'))!;
    world.gmail.add('partly', { threadId: `thread-${main.id}`, body: partlyAgree.body, files: [replyFile(partlyAgree.receipt.filename)] });
    await world.checkAll();
    const issue = (await world.store.list('issues')).find(({ loadNumber }) => loadNumber === '4821')!;
    const path = `/api/issues/${issue.id}`;
    const one = await (await call('GET', path, 'owner')).json();
    expect(one).toMatchObject({ question: { quote: 'You agreed to the unloading fee on the phone.', evidence: [{ filename: '08-unloading-receipt.pdf', emailId: 'partly', number: 0 }] }, choices: ['AGREED', 'NOT_AGREED'] });
    expect((await call('POST', `${path}/answer`, 'owner', { version: one.version, choice: 'PAY_BILLED' })).status).toBe(409);
    const after = await (await call('POST', `${path}/answer`, 'owner', { version: one.version, choice: 'AGREED' })).json();
    expect(after).toMatchObject({ agreedCents: 176122, question: null, draft: { kind: 'CORRECTION', needsApproval: true } });
  });
  it.each([
    ['sends it at once when it needs no approval', false, { sent: 2, state: 'WAITING_FOR_REPLY' }],
    ['sends nothing while the agent is paused', true, { sent: 1, state: 'EMAIL_READY' }],
  ])('%s', async (_, paused, expected) => {
    const own = await makeWorld();
    const other = await makeApp(own, async () => ({}), { allowedEmails: ['owner@example.com'], jobSecret: JOB_SECRET, demoEmails: false });
    try {
      const main = samples.find(({ id }) => id.startsWith('08'))!;
      await own.settings.change({ automaticSending: true }, 'Owner');
      own.gmail.addSample(main);
      await own.checkAll();
      own.reader.replies = [{ points: partlyAgree.points }];
      own.gmail.add('partly', { threadId: `thread-${main.id}`, body: partlyAgree.body, files: [replyFile(partlyAgree.receipt.filename)] });
      await own.checkAll();
      const [issue] = await own.store.list('issues');
      expect(own.gmail.sent).toHaveLength(1);
      await own.settings.change({ paused }, 'Owner');
      const after = await other.get(BillsService).answer(issue!.id, issue!.version, 'AGREED', 'Owner');
      expect({ sent: own.gmail.sent.length, state: after.state }).toEqual(expected);
    } finally {
      await other.close();
    }
  });
  it('links an email only to an open bill from the same sender', async () => {
    world.gmail.add('lost', { threadId: 'other', subject: 'Hello', body: 'We will fix it.' });
    await world.checkAll();
    const listed = (await (await call('GET', '/api/emails/review', 'owner')).json()).find((email: { id: string }) => email.id === 'lost');
    expect(listed.canBeAbout.length).toBeGreaterThan(0);
    expect((await call('POST', '/api/emails/lost/link', 'owner', {})).status).toBe(400);
    expect((await call('POST', '/api/emails/lost/link', 'owner', { issueId: 'FB-999' })).status).toBe(409);
    expect((await call('POST', '/api/emails/lost/link', 'owner', { issueId: listed.canBeAbout[0].id })).status).toBe(200);
    // A check starts by itself, and reads it.
    await expect.poll(() => world.store.get('emails', 'lost')).toMatchObject({ status: 'DONE', replyTo: [listed.canBeAbout[0].id] });
  });
  it('counts how many emails people changed', async () => {
    expect(await (await call('GET', '/api/settings', 'owner')).json()).toMatchObject({ emailsDecided: 1, emailsChanged: 0 });
  });
});

describe('opening an original file', () => {
  it('gives the real document, but only from an email of that bill', async () => {
    const issue = (await world.store.list('issues')).find(({ loadNumber }) => loadNumber === '4821')!;
    const main = samples.find(({ id }) => id.startsWith('08'))!;
    const path = `/api/issues/${issue.id}/emails`;
    const { emails } = await (await call('GET', `/api/issues/${issue.id}`, 'owner')).json();
    expect(emails[0].attachments).toEqual([{ filename: '08-fuel-and-fee-bill.pdf', readable: true, kind: 'BILL' }, { filename: '08-fuel-and-fee-proof.pdf', readable: true, kind: 'PROOF' }]);
    const file = await call('GET', `${path}/${main.id}/files/0`, 'owner');
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(file.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    for (const wrong of [`${path}/${main.id}/files/50`, `${path}/${main.id}/files/-1`, `${path}/${samples[1]!.id}/files/0`, `/api/issues/FB-999/emails/${main.id}/files/0`]) {
      expect((await call('GET', wrong, 'owner')).status).toBe(404);
    }
  });
  it('never sends a file that only pretends to be a PDF or a picture', async () => {
    const issue = (await world.store.list('issues')).find(({ loadNumber }) => loadNumber === '4821')!;
    const page = new TextEncoder().encode('<script>alert(1)</script>');
    world.gmail.add('fake', { files: [{ filename: 'bill.pdf', bytes: page }, { filename: 'photo.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), mimeType: 'text/html' }] });
    await world.store.put('issues', issue.id, { ...issue, emailIds: [...issue.emailIds, 'fake'] });
    const refused = await call('GET', `/api/issues/${issue.id}/emails/fake/files/0`, 'owner');
    expect(refused.status).toBe(415);
    expect(await refused.text()).not.toContain('script');
    expect((await call('GET', `/api/issues/${issue.id}/emails/fake/files/1`, 'owner')).headers.get('content-type')).toBe('image/jpeg');
    world.gmail.failAfter = 0;
    expect((await call('GET', `/api/issues/${issue.id}/emails/fake/files/0`, 'owner')).status).toBe(502);
    world.gmail.failAfter = Infinity;
    await world.store.put('issues', issue.id, issue);
    world.gmail.messages.delete('fake');
  });
});

describe('the demo page', () => {
  it('does not exist when it is off', async () => {
    expect((await call('GET', '/api/demo', 'owner')).status).toBe(404);
    expect((await call('POST', '/api/demo/send', 'owner', { id: '08-fuel-and-fee' })).status).toBe(404);
    expect((await call('POST', '/api/demo/connect', 'owner')).status).toBe(404);
    expect((await call('POST', '/api/demo/start-over', 'owner')).status).toBe(404);
    expect(await (await call('GET', '/api/gmail/callback?code=x&state=trucking.x')).text()).toContain('expired');
  });
});

describe('the diesel price on a bill', () => {
  it('shows the newest price and the one the bill uses', async () => {
    const [first] = (await (await call('GET', '/api/issues', 'owner')).json()).items;
    const { fuel } = await (await call('GET', `/api/issues/${first.id}`, 'owner')).json();
    expect(fuel.latest).toMatchObject({ priceMills: expect.any(Number), publishedAt: expect.any(String) });
    expect(fuel.used).toMatchObject({ priceMills: expect.any(Number), miles: expect.any(Number) });
    expect(fuel.latest.publishedAt >= fuel.used.publishedAt).toBe(true);
    expect(fuel.included).toBe(false);
  });
});

// Needs the built web app, which "npm run build" in web makes.
describe.skipIf(!existsSync(join(import.meta.dirname, '../../web/dist/index.html')))('the screens', () => {
  it.each(['/', '/settings', '/bills/FB-101', '/demo'])('gives the web app at %s, so a refresh works', async (path) => {
    const response = await call('GET', path);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(await response.text()).toContain('<div id="root">');
  });
  it('still says when an address does not exist', async () => {
    expect((await call('GET', '/nothing')).status).toBe(404);
    expect((await call('GET', '/api/nothing')).status).toBe(404);
  });
});
