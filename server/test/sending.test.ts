import { describe, expect, it } from 'vitest';
import { samples } from '../samples/samples.js';
import { detail } from '../src/bills/view.js';
import { MemoryStore } from './memory.store.js';
import { makeWorld, type World } from './world.js';

const MAIN = samples.find(({ id }) => id.startsWith('08'))!;

const issueOf = async (world: World) => (await world.store.get('issues', 'FB-101'))!;
const emailOf = async (world: World) => (await world.store.get('outbox', (await issueOf(world)).outgoingId ?? 'none'))!;
const later = (world: World, minutes: number) => void (world.clock.now = new Date(world.clock.now.getTime() + minutes * 60_000));
const viewOf = async (world: World) => detail(await issueOf(world), await world.store.list('bills'), await world.store.list('outbox'), [], world.clock.now);

async function drafted() {
  const world = await makeWorld();
  world.gmail.addSample(MAIN);
  await world.checkAll();
  return world;
}
const approve = async (world: World, text: string | null = null) => world.disputes.approve('FB-101', (await issueOf(world)).version, text, 'Owner');


function copyOf(store: MemoryStore): MemoryStore {
  const copy = new MemoryStore();
  Object.assign(copy, { data: structuredClone((store as unknown as { data: Map<string, unknown> }).data) });
  return copy;
}

describe('sending only once', () => {
  /** Runs the whole job, and stops it before or after one chosen save or Gmail call. */
  async function run(stops: number[], when: 'BEFORE' | 'AFTER', automatic: boolean, start?: MemoryStore) {
    const world = await makeWorld(start && { store: copyOf(start) });
    await world.store.put('settings', 'current', { ...(await world.settings.current()), automaticSending: automatic });
    world.gmail.addSample(MAIN);
    let steps = 0;
    const watch = <T extends (...args: never[]) => Promise<unknown>>(original: T) =>
      (async (...args: never[]) => {
        const stop = stops.includes(++steps);
        if (stop && when === 'BEFORE') throw new Error('STOPPED');
        const result = await original(...args);
        if (stop) throw new Error('STOPPED');
        return result;
      }) as T;
    const { store, gmail } = world;
    store.put = watch(store.put.bind(store)) as typeof store.put;
    store.create = watch(store.create.bind(store)) as typeof store.create;
    store.transaction = watch(store.transaction.bind(store)) as typeof store.transaction;
    gmail.createDraft = watch(gmail.createDraft.bind(gmail));
    gmail.sendDraft = watch(gmail.sendDraft.bind(gmail));
    gmail.deleteDraft = watch(gmail.deleteDraft.bind(gmail));
    gmail.draftExists = watch(gmail.draftExists.bind(gmail));
    gmail.findSent = watch(gmail.findSent.bind(gmail));
    for (let i = 0; i < 9; i++) {
      await world.jobs.run('SCHEDULE').catch(() => undefined);
      later(world, 30);
      const issue = await store.get('issues', 'FB-101');
      const email = issue?.outgoingId ? await store.get('outbox', issue.outgoingId) : null;
      if (issue && email?.status === 'DRAFT') await world.disputes.approve('FB-101', issue.version, null, 'Owner').catch(() => undefined);
    }
    return { sent: gmail.sent.length, state: (await store.get('issues', 'FB-101'))?.state, steps };
  }
  it.each([[false, 'BEFORE'], [false, 'AFTER'], [true, 'BEFORE'], [true, 'AFTER']] as const)(
    'when automatic is %s and the server stops %s any step', async (automatic, when) => {
      const { steps, ...normal } = await run([], when, automatic);
      expect(normal).toEqual({ sent: 1, state: 'WAITING_FOR_REPLY' });
      expect(steps).toBeGreaterThan(15);
      for (let stopAt = 1; stopAt <= steps; stopAt++) {
        const { sent, state } = await run([stopAt], when, automatic);
        expect({ stopAt, sent, state }).toEqual({ stopAt, ...normal });
      }
    }, 30_000);
  it.each(['BEFORE', 'AFTER'] as const)('also when the recovery is stopped %s a step', async (when) => {
    // Every run starts with the same written email, so the bill is not read again each time.
    const { store } = await drafted();
    const start = store as MemoryStore;
    const { steps } = await run([], when, false, start);
    expect(steps).toBeGreaterThan(8);
    for (let first = 1; first <= steps; first++) {
      for (let second = first + 1; second <= steps + 6; second++) {
        const { sent, state } = await run([first, second], when, false, start);
        expect({ first, second, sent, state }).toEqual({ first, second, sent: 1, state: 'WAITING_FOR_REPLY' });
      }
    }
  }, 60_000);

  it('sends once when many callers try at the same moment', async () => {
    const world = await drafted();
    await approve(world);
    await Promise.all(Array.from({ length: 8 }, () => world.disputes.send('FB-101_r1_DISPUTE')));
    expect(world.gmail.sent).toHaveLength(1);
    expect(world.gmail.drafts.size).toBe(0);
  });
  it('waits before it looks into an email that is still being sent', async () => {
    const world = await drafted();
    await approve(world);
    const send = world.gmail.sendDraft.bind(world.gmail);
    world.gmail.sendDraft = async () => { throw new Error('TIMEOUT'); };
    await world.disputes.send('FB-101_r1_DISPUTE').catch(() => undefined);
    world.gmail.sendDraft = send;
    await world.disputes.send('FB-101_r1_DISPUTE');
    expect(world.gmail.sent).toHaveLength(0);
    later(world, 3);
    await world.disputes.send('FB-101_r1_DISPUTE');
    expect(world.gmail.sent).toHaveLength(1);
  });
  it('asks a person, and never sends again, when nobody can be sure', async () => {
    for (const choice of ['WAS_SENT', 'WRITE_EMAIL'] as const) {
      const world = await drafted();
      await approve(world);
      const send = world.gmail.sendDraft.bind(world.gmail);
      world.gmail.sendDraft = async (id) => { await send(id); throw new Error('TIMEOUT'); };
      world.gmail.findSent = async () => null;
      await world.checkAll();
      await world.checkAll();
      await world.checkAll();
      expect(world.gmail.sent).toHaveLength(1);
      expect(await viewOf(world)).toMatchObject({ state: 'NEEDS_PERSON', next: 'Check if the email was sent', choices: ['WAS_SENT', 'WRITE_EMAIL', 'MORE_TIME', 'PAY_AGREED', 'PAY_BILLED'] });
      expect(await world.issues.answer('FB-101', (await issueOf(world)).version, choice, 'Owner')).toBe('SAVED');
      await world.checkAll();
      expect(world.gmail.sent).toHaveLength(1);
      expect((await issueOf(world)).state).toBe(choice === 'WAS_SENT' ? 'WAITING_FOR_REPLY' : 'EMAIL_READY');
      expect((await emailOf(world)).status).toBe(choice === 'WAS_SENT' ? 'SENT' : 'DRAFT');
    }
  });
});

