import { describe, expect, it } from 'vitest';
import { samples } from '../samples/samples.js';
import { ReconnectGmail } from '../src/gmail/gmail.client.js';
import { safeId } from '../src/store/store.js';
import { makeWorld, REAL_PRICES, TRUCKER } from './world.js';

const sample = (id: string) => samples.find((item) => item.id.startsWith(id))!;
const files = (id: string, kind: string, world: Awaited<ReturnType<typeof makeWorld>>) => {
  world.gmail.addSample(sample(id));
  const name = `${sample(id).id}-${kind}.pdf`;
  const bytes = world.gmail.files.get(`${sample(id).id}/${name}`)!;
  world.gmail.messages.delete(sample(id).id);
  return { filename: name, bytes };
};

describe('issue states', () => {
  it('writes the history of FB-101 in order', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('09'));
    world.gmail.addSample(sample('10'));
    await world.checkAll();
    const events = (await world.store.list('events', { issueId: 'FB-101' })).sort((a, b) => a.issueVersion - b.issueVersion);
    expect(events.map((event) => event.to)).toEqual(['NEW', 'CHECKING', 'NEEDS_PERSON', 'CHECKING', 'OK_TO_PAY']);
    expect(events.map((event) => event.issueVersion)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('who can send a bill', () => {
  it('never shows a stranger\'s or an unverified email to Gemini', async () => {
    const world = await makeWorld();
    const file = files('02', 'bill', world);
    world.gmail.add('stranger', { from: 'Someone <someone@evil.example>', files: [file] });
    world.gmail.add('fake', { files: [file], authentication: 'mx.google.com; dmarc=fail header.from=example.com' });
    world.gmail.add('no-result', { files: [file], authentication: null });
    world.gmail.add('news', { from: 'news@shop.example' });
    world.gmail.add('sent', { files: [file], labels: ['SENT'] });
    await world.checkAll();
    expect(world.reader.requests).toHaveLength(0);
    expect(await world.store.list('issues')).toEqual([]);
    const reasons = Object.fromEntries((await world.store.list('emails')).map((email) => [email.id, email.reviewReason ?? email.status]));
    expect(reasons).toEqual({ stranger: 'UNKNOWN_SENDER', fake: 'SENDER_NOT_VERIFIED', 'no-result': 'SENDER_NOT_VERIFIED', news: 'IGNORED' });
  });
  it('does not let one trucking company send proof for another company\'s load', async () => {
    const world = await makeWorld();
    const bluebird = (await world.store.get('carriers', 'bluebird'))!;
    for (const carrier of await world.store.list('carriers')) {
      if (carrier.id !== 'bluebird') await world.store.put('carriers', carrier.id, { ...carrier, email: 'other@example.com' });
    }
    expect(bluebird.email).toBe(TRUCKER);
    world.gmail.add('proof', { files: [files('05', 'proof', world)] });
    await world.checkAll();
    expect((await world.store.get('loads', safeId('4819')))?.proof).toBeNull();
    expect((await world.store.list('issues'))[0]).toMatchObject({ state: 'NEEDS_PERSON' });
  });
});

describe('proof of delivery that arrives later', () => {
  it('clears the bill that was waiting for it', async () => {
    const world = await makeWorld();
    const proof = files('05', 'proof', world);
    world.gmail.add('bill', { files: [files('05', 'bill', world)] });
    await world.checkAll();
    expect(await world.store.get('issues', 'FB-101')).toMatchObject({ state: 'EMAIL_READY', decision: { action: 'ASK_FOR_PROOF' } });
    world.gmail.add('proof', { files: [proof] });
    await world.checkAll();
    expect(await world.store.get('issues', 'FB-101')).toMatchObject({ state: 'OK_TO_PAY', emailIds: ['bill', 'proof'] });
  });
  it('asks a person when the proof is a photo', async () => {
    const world = await makeWorld();
    const photo = { filename: 'proof.jpg', bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' };
    world.gmail.add('bill', { files: [files('05', 'bill', world), photo] });
    await world.checkAll();
    expect(await world.store.get('issues', 'FB-101')).toMatchObject({ state: 'NEEDS_PERSON', decision: { reason: 'UNREADABLE_DOCUMENT' } });
  });
});

describe('when something fails', () => {
  it('keeps the bill and the order while Gemini is down', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('02'));
    world.gmail.addSample(sample('03'));
    world.reader.next = [{ kind: 'UNAVAILABLE', reason: 'BUSY' }];
    expect(await world.check()).toMatchObject({ emailsRead: 0, moreToDo: true, errors: ['GEMINI_BUSY'] });
    expect(world.reader.requests).toHaveLength(1);
    await world.checkAll();
    expect((await world.store.list('issues')).map((issue) => issue.state)).toEqual(['OK_TO_PAY', 'STOPPED']);
  });
  it('asks a person after two bad answers, and does not keep using requests', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('02'));
    world.reader.next = [{ kind: 'BAD_ANSWER' }, { kind: 'BAD_ANSWER' }];
    await world.checkAll();
    await world.checkAll();
    expect(world.reader.requests).toHaveLength(2);
    expect(await world.store.get('issues', 'FB-101')).toMatchObject({ state: 'NEEDS_PERSON', decision: { reason: 'READING_FAILED' } });
  });
  it('uses no Gemini request for a scan', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('14'));
    await world.checkAll();
    expect(world.reader.requests).toHaveLength(0);
  });
  it('waits for the diesel price, then finishes by itself', async () => {
    const world = await makeWorld({ fetchPrices: async () => { throw new Error('EIA_403'); } });
    world.gmail.addSample(sample('05'));
    expect((await world.check()).errors).toEqual(['EIA_403']);
    expect(await world.store.get('issues', 'FB-101')).toMatchObject({ state: 'CHECKING', decision: { action: 'WAIT_FOR_DIESEL_PRICE' } });
    world.pricesFrom.fetch = async () => REAL_PRICES;
    await world.check();
    expect(await world.store.get('issues', 'FB-101')).toMatchObject({ state: 'OK_TO_PAY' });
    expect(world.reader.requests).toHaveLength(1);
  });
  it('misses nothing and repeats nothing when Gmail fails halfway', async () => {
    const world = await makeWorld();
    for (const id of ['02', '03', '05']) world.gmail.addSample(sample(id));
    world.gmail.failAfter = 1;
    expect((await world.check()).errors).toEqual(['GMAIL_500']);
    expect((await world.store.get('gmail', 'connection'))?.historyId).toBeNull();
    world.gmail.failAfter = Infinity;
    await world.checkAll();
    expect(await world.store.list('emails')).toHaveLength(3);
    expect(await world.store.list('issues')).toHaveLength(3);
  });
  it('reads recent email again when the saved position is too old', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('02'));
    await world.checkAll();
    world.gmail.addSample(sample('05'));
    world.gmail.oldestPosition = 1000;
    await world.checkAll();
    expect(await world.store.list('issues')).toHaveLength(2);
  });
  it('shows that Gmail must be connected again', async () => {
    const world = await makeWorld();
    world.gmail.profile = async () => { throw new ReconnectGmail(); };
    expect((await world.check()).errors).toEqual(['GMAIL_RECONNECT']);
    expect((await world.store.get('gmail', 'connection'))?.status).toBe('RECONNECT');
  });
  it('gives the same result when it stops at any save and starts again', async () => {
    const chosen = ['02', '03', '09', '10', '11', '14'].map(sample);
    const result = async (stopAt: number) => {
      const world = await makeWorld();
      for (const item of chosen) world.gmail.addSample(item);
      let saves = 0;
      const { store } = world;
      const stop = <T extends (...args: never[]) => Promise<unknown>>(original: T) =>
        ((...args: never[]) => (++saves === stopAt ? Promise.reject(new Error('STOPPED')) : original(...args))) as T;
      store.put = stop(store.put.bind(store)) as typeof store.put;
      store.create = stop(store.create.bind(store)) as typeof store.create;
      store.transaction = stop(store.transaction.bind(store)) as typeof store.transaction;
      for (let i = 0; i < 6; i++) {
        await world.jobs.run('SCHEDULE').catch(() => undefined);
        world.clock.now = new Date(world.clock.now.getTime() + 30 * 60_000);
      }
      const issues = (await store.list('issues')).map(({ id, state, title, emailIds }) => ({ id, state, title, emailIds }));
      return { issues: issues.sort((a, b) => a.id.localeCompare(b.id)), bills: (await store.list('bills')).length, saves };
    };
    const normal = await result(Infinity);
    expect(normal.issues).toHaveLength(5);
    expect(normal.saves).toBeGreaterThan(40);
    const { saves } = normal;
    for (let stopAt = 1; stopAt <= saves; stopAt++) {
      const { issues, bills } = await result(stopAt);
      expect({ stopAt, issues, bills }).toEqual({ stopAt, issues: normal.issues, bills: normal.bills });
    }
  }, 30_000);
});

describe('the lock', () => {
  it('lets only one check run at a time', async () => {
    const world = await makeWorld();
    const results = await Promise.all([world.jobs.run('PERSON'), world.jobs.run('SCHEDULE')]);
    expect(results.filter((result) => 'alreadyRunning' in result)).toHaveLength(1);
  });
  it('runs out after a crash', async () => {
    const world = await makeWorld();
    await world.store.put('locks', 'check', { owner: 'crashed', expiresAt: '2026-12-26T12:05:00Z' });
    expect(await world.jobs.run('SCHEDULE')).toEqual({ alreadyRunning: true });
    world.clock.now = new Date('2026-12-26T12:06:00Z');
    expect(await world.jobs.run('SCHEDULE')).toMatchObject({ errors: [] });
  });
});
