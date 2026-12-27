import { describe, expect, it } from 'vitest';
import { samples } from '../samples/samples.js';
import { sampleFiles } from '../samples/read-files.js';
import { pricePipe } from '../src/bills/dto/decision.dto.js';
import { detail } from '../src/bills/view.js';
import { StartOver } from '../src/demo/start-over.service.js';
import { manyRejected } from '../src/jobs/status.service.js';
import { safeId } from '../src/store/store.js';
import type { IssueRecord } from '../src/store/records.js';
import { makeWorld, type World } from './world.js';

const sample = (start: string) => samples.find(({ id }) => id.startsWith(start))!;
const issueOf = async (world: World, id = 'FB-101') => (await world.store.get('issues', id))!;
const viewOf = async (world: World, id = 'FB-101') => detail(await issueOf(world, id), await world.store.list('bills', { issueId: id }), await world.store.list('outbox', { issueId: id }), [], world.clock.now);
const terms = (tripPriceCents: number, fees: { name: string; amountCents: number }[] = []) => ({
  pickupAt: '2026-12-23T08:00:00-06:00', agreement: { tripPriceCents, fuel: { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 620 }, fees },
});

/** The main example, but nobody saved its load. */
async function unknownLoad(start = '08') {
  const world = await makeWorld();
  await world.store.transaction(async (transaction) => transaction.remove('loads', safeId(sample(start).bill.loadNumber)));
  world.gmail.addSample(sample(start));
  await world.checkAll();
  return world;
}

describe('a load without an agreed price', () => {
  it('is checked as soon as a person enters it, with the proof that came with the bill', async () => {
    const world = await unknownLoad();
    expect(await viewOf(world)).toMatchObject({ state: 'NEEDS_PERSON', askPrice: { fees: [{ name: 'Unloading fee', amountCents: 7500 }] }, choices: ['PAY_BILLED'] });
    const { version } = await issueOf(world);
    const twice = await Promise.all([1, 2].map(() => world.issues.setPrice('FB-101', version, terms(145000), 'Sam')));
    expect(twice.sort()).toEqual(['CHANGED', 'SAVED']);
    const after = await issueOf(world);
    expect(after).toMatchObject({ state: 'EMAIL_READY', decision: { action: 'DISPUTE', overchargeCents: 9856 } });
    expect(after.findings.map(({ type }) => type)).toEqual(['FUEL_WRONG', 'FEE_NOT_AGREED']);
    expect((await viewOf(world)).askPrice).toBeNull();
    expect(await world.store.get('loads', safeId('4821'))).toMatchObject({ addedBy: 'Sam', carrierId: 'bluebird', agreements: [{ tripPriceCents: 145000, savedBy: 'Sam' }], proof: { deliveredOn: '2026-12-24' } });
    expect((await world.store.list('events', { issueId: 'FB-101' })).some(({ by, what }) => by === 'Sam' && what === 'Entered the agreed price')).toBe(true);
    expect(world.gmail.sent).toHaveLength(0);
  });
  it('accepts a fee the person says was agreed', async () => {
    const world = await unknownLoad();
    await world.issues.setPrice('FB-101', (await issueOf(world)).version, terms(145000, [{ name: 'Unloading fee', amountCents: 7500 }]), 'Sam');
    expect(await issueOf(world)).toMatchObject({ decision: { overchargeCents: 2356 }, expected: { totalCents: 176122 } });
  });
  it('clears a correct bill, and still asks for a proof that never came', async () => {
    const world = await unknownLoad('05');
    const price = { ...terms(135000), agreement: { ...terms(135000).agreement, fuel: { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 540 } } };
    expect(await world.issues.setPrice('FB-101', (await issueOf(world)).version, price, 'Sam')).toBe('SAVED');
    expect(await issueOf(world)).toMatchObject({ state: 'OK_TO_PAY' });

    const other = await unknownLoad('06');
    const second = { ...terms(89000), agreement: { ...terms(89000).agreement, fuel: { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 300 } } };
    await other.issues.setPrice('FB-101', (await issueOf(other)).version, second, 'Sam');
    expect(await issueOf(other)).toMatchObject({ state: 'EMAIL_READY', decision: { action: 'ASK_FOR_PROOF' } });
  });
  it('also checks a second bill that waited for the same price', async () => {
    const world = await unknownLoad('02');
    world.gmail.addSample(sample('03'));
    await world.checkAll();
    expect(await issueOf(world, 'FB-102')).toMatchObject({ state: 'NEEDS_PERSON' });
    const price = { pickupAt: '2026-12-17T08:00:00-06:00', agreement: { tripPriceCents: 118000, fuel: { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 610 }, fees: [] } };
    await world.issues.setPrice('FB-101', (await issueOf(world)).version, price, 'Sam');
    expect(await issueOf(world)).toMatchObject({ state: 'OK_TO_PAY' });
    expect(await issueOf(world, 'FB-102')).toMatchObject({ state: 'STOPPED' });
  });
  it('refuses a pickup in the future or before the saved diesel prices, and changes nothing', async () => {
    const world = await unknownLoad();
    const { version } = await issueOf(world);
    for (const pickupAt of ['2027-01-05T08:00:00-06:00', '2020-01-05T08:00:00-06:00']) {
      expect(await world.issues.setPrice('FB-101', version, { ...terms(145000), pickupAt }, 'Sam')).toBe('NO_DIESEL_PRICE');
    }
    expect(await world.store.get('loads', safeId('4821'))).toBeNull();
    expect((await issueOf(world)).version).toBe(version);
  });
  it('cannot change a price that was already agreed', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('08'));
    await world.checkAll();
    expect(await world.issues.setPrice('FB-101', (await issueOf(world)).version, terms(999999), 'Sam')).toBe('NOT_ALLOWED');
    expect(await world.issues.setPrice('FB-999', 1, terms(1), 'Sam')).toBe('NOT_FOUND');
  });
  it('is removed by starting over', async () => {
    const world = await unknownLoad();
    await world.issues.setPrice('FB-101', (await issueOf(world)).version, terms(145000), 'Sam');
    expect(await new StartOver(world.store, world.gmail, world.jobs, { busy: false }).run()).toBe('DONE');
    expect(await world.store.get('loads', safeId('4821'))).toBeNull();
    expect(await world.store.get('loads', safeId('4830'))).not.toBeNull();
  });
  it('refuses a form that cannot be a real agreement', () => {
    const good = { version: 1, pickupAt: '2026-12-23T08:00:00-06:00', tripPriceCents: 145000, fuel: null, fees: [] };
    expect(pricePipe.transform(good)).toMatchObject({ version: 1, price: { agreement: { tripPriceCents: 145000, fuel: null } } });
    const fuel = { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 620 };
    for (const bad of [{ version: 'x' }, { tripPriceCents: 0 }, { tripPriceCents: 1.5 }, { tripPriceCents: 1e9 }, { pickupAt: '2026-12-23' }, { pickupAt: '2026-13-40T08:00:00-06:00' },
      { fuel: undefined }, { fuel: { ...fuel, milesPerGallonTenths: 0 } }, { fuel: { ...fuel, miles: -1 } }, { fees: null }, { fees: [{ name: '', amountCents: 5 }] }, { fees: [{ name: 'Fee', amountCents: -5 }] }]) {
      expect(() => pricePipe.transform({ ...good, ...bad })).toThrow();
    }
  });
});

describe('a waiting-time fee', () => {
  it('is held for a person, even when small emails go out without asking', async () => {
    const world = await makeWorld();
    await world.settings.change({ automaticSending: true }, 'Owner');
    world.gmail.addSample(sample('09'));
    await world.checkAll();
    expect(await issueOf(world)).toMatchObject({ state: 'NEEDS_PERSON', decision: { reason: 'WAITING_FEE' } });
    expect(world.gmail.sent).toHaveLength(0);
    expect((await viewOf(world)).choices).toEqual(['WRITE_EMAIL', 'MORE_TIME', 'PAY_AGREED', 'PAY_BILLED']);
  });
  it('can be disputed by a person, and comes back when they disagree', async () => {
    const world = await makeWorld();
    world.gmail.addSample(sample('09'));
    await world.checkAll();
    await world.issues.answer('FB-101', (await issueOf(world)).version, 'WRITE_EMAIL', 'Owner');
    await world.check();
    expect(await world.disputes.approve('FB-101', (await issueOf(world)).version, null, 'Owner')).toBe('SAVED');
    await world.check();
    expect(world.gmail.sent).toHaveLength(1);
    world.reader.replies = [{ points: { Waiting: ['DISAGREES', 'The driver waited four hours.'] } }];
    world.gmail.add('no', { threadId: `thread-${sample('09').id}`, body: 'The driver waited four hours.' });
    await world.checkAll();
    expect(await issueOf(world)).toMatchObject({ state: 'NEEDS_PERSON' });
  });
  it('is fine when that exact fee was agreed', async () => {
    const world = await makeWorld();
    const load = (await world.store.get('loads', safeId('4798')))!;
    await world.store.put('loads', safeId('4798'), { ...load, agreements: [{ ...load.agreements[0]!, fees: [{ name: 'Waiting fee', amountCents: 12000 }] }] });
    world.gmail.add('bill', { files: sampleFiles(sample('09')) });
    await world.checkAll();
    expect((await issueOf(world)).state).toBe('OK_TO_PAY');
  });
});

describe('many numbers that could not be confirmed', () => {
  const issues = (pattern: string) => [...pattern].map((mark, number) => ({
    number, billId: `b${number}`, decision: mark === 'x' ? { action: 'ASK_PERSON', reason: 'AMOUNT_NOT_IN_DOCUMENT' } : { action: 'OK_TO_PAY' },
  })) as IssueRecord[];
  it.each([
    ['', false], ['xx', false], ['xxx', true], ['.......xx.', false], ['.......xxx', true],
    ['....................xxx.......', true], ['x.x.x.x.x.x.x.x.x.x.xxx.......', false], ['xxxxx..........', false],
  ])('%s: %s', (pattern, warns) => expect(manyRejected(issues(pattern))).toBe(warns));
});
