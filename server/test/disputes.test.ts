import { describe, expect, it } from 'vitest';
import { replyFile } from '../samples/replies.js';
import { samples } from '../samples/samples.js';
import { detail } from '../src/bills/view.js';
import { sampleFiles } from '../samples/read-files.js';
import { makeWorld, parseRaw, TRUCKER, type World } from './world.js';

const sample = (start: string) => samples.find(({ id }) => id.startsWith(start))!;
/** The FB-108 example of the design: fuel and an unloading fee, $98.56 too much. */
const MAIN = sample('08');
const PROOF = sample('06');

const issueOf = async (world: World) => (await world.store.get('issues', 'FB-101'))!;
const emailOf = async (world: World) => (await world.store.get('outbox', (await issueOf(world)).outgoingId ?? 'none'))!;
const viewOf = async (world: World) => detail(await issueOf(world), await world.store.list('bills'), await world.store.list('outbox'), await world.store.list('emails'), world.clock.now);

async function drafted(options: { item?: (typeof samples)[number]; settings?: object } = {}) {
  const world = await makeWorld();
  if (options.settings) await world.store.put('settings', 'current', { ...(await world.settings.current()), ...options.settings });
  world.gmail.addSample(options.item ?? MAIN);
  await world.checkAll();
  return world;
}
const approve = async (world: World, text: string | null = null) => world.disputes.approve('FB-101', (await issueOf(world)).version, text, 'Owner');

describe('the dispute email', () => {
  it('has every fact, filled in by code, and waits for approval', async () => {
    const world = await drafted();
    const email = await emailOf(world);
    expect(email).toMatchObject({ id: 'FB-101_r1_DISPUTE', status: 'DRAFT', to: TRUCKER, writtenBy: 'GEMINI', subject: `Re: ${MAIN.subject}` });
    expect(email.body).toBe([
      'Hello Bluebird Haulage,', '', `Thank you for bill ${MAIN.bill.billNumber} for load 4821. We found this:`, '',
      '- Fuel: you billed $259.78. The agreed amount is $236.22, so this is $23.56 too much. Diesel was $4.786 a gallon at pickup, which makes $0.381 a mile for 620 miles. The billed amount matches the previous week\'s diesel price.',
      '- Unloading fee: you billed $75.00. We have no record of agreeing to this charge.', '',
      'Please send a corrected bill for $1,686.22.', '', 'Kind regards,', 'Miller Supply Co.',
    ].join('\n'));
    expect(world.gmail.drafts.size + world.gmail.sent.length).toBe(0);
    expect(await viewOf(world)).toMatchObject({ group: 'YOU', draft: { needsApproval: true, body: email.body } });
  });
  it('asks for missing proof', async () => {
    const world = await drafted({ item: PROOF });
    expect(await emailOf(world)).toMatchObject({ id: 'FB-101_r1_PROOF', status: 'DRAFT' });
    expect((await emailOf(world)).body).toContain('Proof of delivery: we have not received it');
  });
  it('asks for a wrong charge and missing proof in one email', async () => {
    const world = await makeWorld();
    world.gmail.add(MAIN.id, { files: sampleFiles(MAIN).filter(({ filename }) => filename.endsWith('-bill.pdf')) });
    await world.checkAll();
    const { id, body } = await emailOf(world);
    expect(id).toBe('FB-101_r1_DISPUTE');
    expect(body).toMatch(/Fuel: you billed[\s\S]*Proof of delivery: we have not received it/);
  });
  it('uses one request for each email, and the standard text when Gemini cannot help', async () => {
    for (const answer of [null, 'Please pay $5.00 {{problems}}']) {
      const world = await makeWorld();
      world.writer.next = [answer];
      world.gmail.addSample(MAIN);
      await world.checkAll();
      await world.check();
      expect(world.writer.plans).toHaveLength(1);
      expect(await emailOf(world)).toMatchObject({ writtenBy: 'STANDARD_TEXT', status: 'DRAFT' });
      expect((await emailOf(world)).body).toContain('The total should be $1,686.22. Please send us a corrected bill.');
    }
  });
});

describe('approve, edit and reject', () => {
  it('sends the approved email once, in the same conversation', async () => {
    const world = await drafted();
    expect(await approve(world)).toBe('SAVED');
    await world.disputes.send('FB-101_r1_DISPUTE');
    await world.checkAll();
    expect(world.gmail.sent).toHaveLength(1);
    expect(world.gmail.sent[0]!.threadId).toBe(`thread-${MAIN.id}`);
    expect(parseRaw(world.gmail.sent[0]!.raw).body).toBe((await emailOf(world)).body);
    expect(await issueOf(world)).toMatchObject({ state: 'WAITING_FOR_REPLY' });
    expect(world.gmail.drafts.size).toBe(0);
    const events = (await world.store.list('events')).sort((a, b) => a.issueVersion - b.issueVersion).map(({ by, what }) => `${by}: ${what}`);
    expect(events.slice(-3)).toEqual(['agent: Wrote the email and asked for approval', 'Owner: Approved the email', 'agent: Sent the email']);
  });
  it('sends the person\'s own text', async () => {
    const world = await drafted();
    await approve(world, 'Hello,\r\nplease fix the fuel.');
    await world.check();
    expect(parseRaw(world.gmail.sent[0]!.raw).body).toBe('Hello,\nplease fix the fuel.');
    expect(await emailOf(world)).toMatchObject({ edited: true, approvedBy: 'Owner' });
  });
  it('refuses an old version, and a second approval', async () => {
    const world = await drafted();
    const { version } = await issueOf(world);
    expect(await world.disputes.approve('FB-101', version - 1, null, 'Owner')).toBe('CHANGED');
    expect(await world.disputes.approve('FB-999', 1, null, 'Owner')).toBe('NOT_FOUND');
    const both = await Promise.all([1, 2].map(() => world.disputes.approve('FB-101', version, null, 'Owner')));
    expect(both.sort()).toEqual(['CHANGED', 'SAVED']);
  });
  it('holds a rejected bill, never sends it, and can write a new email that always needs approval', async () => {
    const world = await drafted({ settings: { automaticSending: true, limitCents: 0 } });
    expect(await world.disputes.reject('FB-101', (await issueOf(world)).version, 'Owner')).toBe('SAVED');
    await world.checkAll();
    expect(world.gmail.sent).toHaveLength(0);
    expect(await viewOf(world)).toMatchObject({ state: 'NEEDS_PERSON', draft: null, choices: ['WRITE_EMAIL', 'MORE_TIME', 'PAY_AGREED', 'PAY_BILLED'], next: 'You rejected the email. On hold until you decide' });

    await world.store.put('settings', 'current', { ...(await world.settings.current()), limitCents: 100_000 });
    expect(await world.issues.answer('FB-101', (await issueOf(world)).version, 'WRITE_EMAIL', 'Owner')).toBe('SAVED');
    await world.checkAll();
    expect(await emailOf(world)).toMatchObject({ status: 'DRAFT', round: 1 });
    expect(world.gmail.sent).toHaveLength(0);
  });
  it('can ask the trucking company about a charge that is too low', async () => {
    const world = await drafted({ item: sample('04') });
    expect((await viewOf(world)).choices).toContain('WRITE_EMAIL');
    await world.issues.answer('FB-101', (await issueOf(world)).version, 'WRITE_EMAIL', 'Owner');
    await world.checkAll();
    expect((await emailOf(world)).body).toContain('Trip price: you billed $1,120.00. The agreed amount is $1,210.00, so this is $90.00 too little.');
  });
});

describe('sending without asking', () => {
  const over = 9856;
  it.each([[over - 1, 0], [over, 1], [over + 1, 1]])('with a limit of %i cents, sends %i', async (limitCents, count) => {
    const world = await drafted({ settings: { automaticSending: true, limitCents } });
    expect(world.gmail.sent).toHaveLength(count);
    expect((await emailOf(world)).status).toBe(count ? 'SENT' : 'DRAFT');
  });
  it('sends nothing by itself when the switch is off', async () => {
    expect((await drafted({ settings: { limitCents: 1_000_000 } })).gmail.sent).toHaveLength(0);
  });
  it('sends nothing while paused, and checks the rules again afterwards', async () => {
    const world = await drafted({ settings: { automaticSending: true, paused: true } });
    await world.check();
    expect(world.gmail.sent).toHaveLength(0);
    await world.settings.change({ paused: false, automaticSending: false }, 'Owner');
    await world.check();
    expect(world.gmail.sent).toHaveLength(0);
    expect(await emailOf(world)).toMatchObject({ status: 'DRAFT', approvedBy: null });
  });
  it('stops when someone pauses the agent at the last moment', async () => {
    const world = await drafted();
    await approve(world);
    const create = world.gmail.createDraft.bind(world.gmail);
    world.gmail.createDraft = async (...args) => {
      const id = await create(...args);
      await world.settings.change({ paused: true }, 'Owner');
      return id;
    };
    await world.disputes.send('FB-101_r1_DISPUTE');
    expect(world.gmail.sent).toHaveLength(0);
    await world.settings.change({ paused: false }, 'Owner');
    await world.check();
    expect(world.gmail.sent).toHaveLength(1);
  });
  it('keeps an approved email while paused, and sends it later', async () => {
    const world = await drafted({ settings: { paused: true } });
    await approve(world);
    await world.check();
    expect(world.gmail.sent).toHaveLength(0);
    await world.settings.change({ paused: false }, 'Owner');
    await world.check();
    expect(world.gmail.sent).toHaveLength(1);
  });
});

describe('before sending', () => {
  it('stops when a new reply has arrived, and asks again', async () => {
    const world = await drafted();
    await approve(world);
    world.reader.replies = [{ points: { Fuel: ['AGREES', 'Sorry, we will fix it.'], Unloading: ['AGREES', 'Sorry, we will fix it.'] } }];
    world.gmail.add('reply', { threadId: `thread-${MAIN.id}`, body: 'Sorry, we will fix it.' });
    await world.disputes.send('FB-101_r1_DISPUTE');
    expect(world.gmail.sent).toHaveLength(0);
    expect(await emailOf(world)).toMatchObject({ status: 'DRAFT', approvedBy: null });
    // Once the reply has been read, the person can decide again.
    await world.checkAll();
    await approve(world);
    await world.check();
    expect(world.gmail.sent).toHaveLength(1);
  });
  it('cancels the email when a corrected bill arrives first', async () => {
    const world = await makeWorld();
    world.gmail.addSample(MAIN);
    await world.checkAll();
    await approve(world);
    await world.settings.change({ paused: true }, 'Owner');
    world.gmail.add('fixed', { subject: MAIN.subject, body: 'Our corrected bill.', files: [replyFile('28-corrected-no-fee-bill.pdf')] });
    await world.checkAll();
    await world.settings.change({ paused: false }, 'Owner');
    await world.checkAll();
    expect(await issueOf(world)).toMatchObject({ state: 'OK_TO_PAY' });
    expect(world.gmail.sent).toHaveLength(0);
    expect((await world.store.list('outbox')).map(({ status }) => status)).toEqual(['CANCELLED']);
    expect(world.gmail.drafts.size).toBe(0);
  });
  it('never writes to an address that is not on the list', async () => {
    const world = await makeWorld();
    for (const carrier of await world.store.list('carriers')) await world.store.put('carriers', carrier.id, { ...carrier, email: 'stranger@example.com' });
    world.gmail.add(MAIN.id, { from: 'stranger@example.com', files: sampleFiles(MAIN), subject: MAIN.subject });
    await world.checkAll();
    expect(await issueOf(world)).toMatchObject({ state: 'NEEDS_PERSON', note: 'NO_ADDRESS' });
    expect(await world.store.list('outbox')).toEqual([]);
  });
  it('gives the issue to a person after two emails', async () => {
    const world = await drafted();
    const issue = await issueOf(world);
    const email = await emailOf(world);
    for (const round of [1, 2]) await world.store.put('outbox', `old-${round}`, { ...email, id: `old-${round}`, status: 'SENT' });
    await world.store.put('issues', issue.id, { ...issue, version: issue.version + 1 });
    await world.checkAll();
    expect(await issueOf(world)).toMatchObject({ state: 'NEEDS_PERSON', note: 'TWO_ROUNDS' });
    expect(world.gmail.sent).toHaveLength(0);
  });
});
