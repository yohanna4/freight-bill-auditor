import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { demoAnswers, demoBills, demoReplies } from '../samples/demo-texts.js';
import { demoFile, loadDemoEmails } from '../src/demo/demo-emails.js';
import { StartOver } from '../src/demo/start-over.service.js';
import { DemoService } from '../src/demo/demo.service.js';
import { HISTORY } from '../src/store/store.js';
import { FakeTrucker, makeWorld } from './world.js';

async function open(connected = true) {
  const world = await makeWorld();
  if (connected) await world.store.put('gmail', 'trucking', { address: 'trucking.company@example.com', encryptedRefreshToken: 'x', historyId: null, status: 'CONNECTED' });
  const trucker = new FakeTrucker(world.gmail);
  const demo = new DemoService(world.store, trucker, 'agent@example.com', loadDemoEmails());
  const issue = async () => (await world.store.get('issues', 'FB-101'))!;
  const approve = async () => { await world.disputes.approve('FB-101', (await issue()).version, null, 'Owner'); await world.check(); };
  return { world, trucker, demo, issue, approve };
}

describe('playing the trucking company', () => {
  it('has every prepared email and its files', () => {
    expect(loadDemoEmails()).toEqual({ bills: demoBills, replies: demoReplies });
    for (const { files } of [...demoBills, ...demoReplies]) for (const file of files) expect(demoFile(file).bytes.length).toBeGreaterThan(100);
    expect(demoBills[0]!.id).toBe('08-fuel-and-fee');
    expect(existsSync(new URL('../samples/demo-emails.json', import.meta.url))).toBe(true);
  });
  it('plays FB-108 from start to end', async () => {
    const { world, trucker, demo, issue, approve } = await open();
    expect((await demo.choices()).replies).toEqual([]);
    expect(await demo.sendBill('08-fuel-and-fee')).toBe('SENT');
    await world.checkAll();
    expect((await demo.choices()).replies).toEqual([]);
    await approve();
    expect((await demo.choices()).replies[0]!.choices.map(({ id }) => id)).toEqual(['partly-agree', '27-corrected-with-fee', '28-corrected-no-fee', '29-still-wrong', 'agree', 'disagree', 'unclear', 'new-bank']);
    world.reader.replies = [{ points: demoAnswers[0]!.points }];
    expect(await demo.sendReply('partly-agree', 'FB-101')).toBe('SENT');
    await world.checkAll();
    expect(await world.replies.answer('FB-101', (await issue()).version, true, 'Sam')).toBe('SAVED');
    await world.check();
    await approve();
    expect(await demo.sendReply('27-corrected-with-fee', 'FB-101')).toBe('SENT');
    await world.checkAll();
    expect(await issue()).toMatchObject({ state: 'OK_TO_PAY', expected: { totalCents: 176122 } });
    expect(new Set(trucker.sent.map(({ to }) => to))).toEqual(new Set(['agent@example.com']));
    expect(trucker.sent[1]).toMatchObject({ inReplyTo: expect.stringMatching(/^<.+>$/), files: ['08-unloading-receipt.pdf'] });
    expect((await demo.choices()).replies).toEqual([]);
  });
  it('sends every prepared bill as an email the agent accepts', async () => {
    const { world, demo } = await open();
    for (const { id } of demoBills) expect(await demo.sendBill(id)).toBe('SENT');
    await world.checkAll();
    const emails = await world.store.list('emails');
    expect(emails).toHaveLength(demoBills.length);
    expect(emails.filter(({ status }) => status === 'TO_READ' || status === 'IGNORED')).toEqual([]);
  });
  it('sends nothing it was not given, or before it can', async () => {
    const { world, trucker, demo, approve } = await open();
    expect(await demo.sendBill('../secrets')).toBe('NOT_FOUND');
    expect(await demo.sendReply('agree', 'FB-101')).toBe('NOT_FOUND');
    await demo.sendBill('08-fuel-and-fee');
    await world.checkAll();
    expect(await demo.sendReply('agree', 'FB-101')).toBe('NOT_FOUND');
    await approve();
    expect(await demo.sendReply('late-proof', 'FB-101')).toBe('NOT_FOUND');
    trucker.findReceived = async () => null;
    expect(await demo.sendReply('agree', 'FB-101')).toBe('NOT_RECEIVED');
    expect(trucker.sent).toHaveLength(1);
    const off = await open(false);
    expect(await off.demo.sendBill('08-fuel-and-fee')).toBe('NOT_CONNECTED');
  });
});

describe('starting over', () => {
  const restart = (world: Awaited<ReturnType<typeof makeWorld>>, busy = false) => new StartOver(world.store, world.gmail, world.jobs, { busy }).run();
  it('plays the same demo twice with the same result, and keeps everything else', async () => {
    const { world, demo } = await open();
    const kept = async () => JSON.stringify(await Promise.all((['carriers', 'loads', 'dieselPrices', 'settings'] as const).map((name) => world.store.list(name))));
    await world.settings.change({ limitCents: 5000 }, 'Owner');
    const play = async (id: string) => {
      const now = async () => (await world.store.get('issues', id))!;
      await demo.sendBill('08-fuel-and-fee');
      await world.checkAll();
      await world.disputes.approve(id, (await now()).version, null, 'Owner');
      await world.check();
      world.reader.replies = [{ points: demoAnswers[0]!.points }];
      expect(await demo.sendReply('partly-agree', id)).toBe('SENT');
      await world.checkAll();
      expect(await world.replies.answer(id, (await now()).version, true, 'Sam')).toBe('SAVED');
      const { state, expected, decision, title } = await now();
      return { state, expected, decision, title };
    };
    // The first check saves the diesel prices.
    await world.check();
    const before = await kept();
    const first = await play('FB-101');
    expect(await kept()).not.toBe(before);
    expect(await restart(world)).toBe('DONE');
    expect(await kept()).toBe(before);
    for (const name of HISTORY) expect(await world.store.list(name)).toEqual([]);
    expect(await world.store.get('gmail', 'trucking')).not.toBeNull();
    // Nothing old is read again, even though it is all still in Gmail.
    await world.check();
    expect(await world.store.list('emails')).toEqual([]);
    expect(await play('FB-102')).toEqual(first);
  });
  it('changes nothing while the agent is working or sending', async () => {
    const { world, demo } = await open();
    await demo.sendBill('08-fuel-and-fee');
    await world.checkAll();
    expect(await restart(world, true)).toBe('BUSY');
    await world.store.put('locks', 'check', { owner: 'x', expiresAt: '2999-01-01T00:00:00Z' });
    expect(await restart(world)).toBe('BUSY');
    await world.store.put('locks', 'check', { owner: 'x', expiresAt: '2000-01-01T00:00:00Z' });
    const [email] = await world.store.list('outbox');
    await world.store.put('outbox', email!.id, { ...email!, status: 'SENDING' });
    expect(await restart(world)).toBe('BUSY');
    expect(await world.store.list('issues')).toHaveLength(1);
    await world.store.put('outbox', email!.id, email!);
    world.gmail.profile = async () => { throw new Error('GMAIL_500'); };
    await expect(restart(world)).rejects.toThrow('GMAIL_500');
    expect(await world.store.list('issues')).toHaveLength(1);
    expect(await world.store.get('locks', 'check')).toBeNull();
  });
});
