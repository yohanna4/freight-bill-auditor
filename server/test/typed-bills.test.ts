import { describe, expect, it } from 'vitest';
import { typedBill } from '../samples/demo-texts.js';
import { sampleFiles } from '../samples/read-files.js';
import { samples } from '../samples/samples.js';
import { detail } from '../src/bills/view.js';
import { mayHoldBill } from '../src/issues/bill-reading/to-bill.js';
import type { ReadDocument } from '../src/reader/reading.js';
import { makeWorld, type World } from './world.js';

const files = (id: string) => sampleFiles(samples.find((sample) => sample.id.startsWith(id))!);
const proof = (id: string) => files(id).filter(({ filename }) => filename.endsWith('-proof.pdf'));
const states = async (world: World) => (await world.store.list('issues')).map(({ loadNumber, state }) => [loadNumber, state]);
async function send(body: string, attached: ReturnType<typeof files> = []) {
  const world = await makeWorld();
  world.gmail.add('typed', { subject: 'Our bills', body, files: attached });
  await world.checkAll();
  return world;
}

describe('bills typed in the email', () => {
  it('checks one typed bill like an attached one', async () => {
    const world = await send(`Bluebird Haulage\n${typedBill('08')}`, proof('08'));
    expect(await world.store.list('issues')).toMatchObject([{ loadNumber: '4821', state: 'EMAIL_READY', decision: { action: 'DISPUTE', overchargeCents: 9856 } }]);
  });
  it('checks one or more in the same email, each on its own', async () => {
    const world = await send(`Bills for loads 4821, 4830 from Bluebird Haulage\n\n${typedBill('08')}\n\n${typedBill('12')}`, [...proof('12'), ...proof('08')]);
    expect(await states(world)).toEqual([['4821', 'EMAIL_READY'], ['4830', 'OK_TO_PAY']]);
    expect(world.reader.requests).toHaveLength(1);
    const bills = await world.store.list('bills');
    expect(bills.map(({ id }) => id)).toEqual(['typed-0', 'typed-0-2']);
    // There is no file to open, so the app shows the email instead.
    const [issue] = await world.store.list('issues');
    expect(detail(issue!, bills, [], await world.store.list('emails'), new Date()).source).toEqual({ emailId: 'typed', file: null, several: true });
    expect((await world.store.list('bills'))[0]!.documentText).not.toContain('4830');
  });
  it('checks typed and attached bills together', async () => {
    const world = await send(`Bluebird Haulage\n${typedBill('08')}`, [...files('05'), ...proof('08')]);
    expect(await states(world)).toEqual([['4821', 'EMAIL_READY'], ['4819', 'OK_TO_PAY']]);
  });
  it('counts a bill once when it is typed and attached', async () => {
    const world = await send(`Bluebird Haulage\n${typedBill('08')}`, files('08'));
    expect(await states(world)).toEqual([['4821', 'EMAIL_READY']]);
    expect((await world.store.list('bills')).map(({ id }) => id)).toEqual(['typed-1']);
  });
  it('asks a person when the typed and attached amounts are different', async () => {
    const world = await send(`Bluebird Haulage\n${typedBill('08').replace('259.78', '236.22').replace('1,784.78', '1,761.22')}`, files('08'));
    expect((await world.store.list('bills')).length).toBe(2);
    expect((await states(world)).every(([, state]) => state !== 'OK_TO_PAY')).toBe(true);
  });
  it('checks a corrected bill typed in a reply', async () => {
    const world = await send(`Bluebird Haulage\n${typedBill('08')}`, proof('08'));
    const issue = (await world.store.get('issues', 'FB-101'))!;
    await world.disputes.approve('FB-101', issue.version, null, 'Owner');
    await world.check();
    const fixed = 'Bluebird Haulage\nBill BH-2291-B for load 4821\nTrip price: $1,450.00\nFuel surcharge: $236.22\nTotal: $1,686.22';
    world.gmail.add('reply', { threadId: 'thread-typed', body: `${fixed}\n\nOn Sat, Dec 26, 2026 Miller wrote:\n> Unloading fee: $75.00` });
    await world.checkAll();
    expect(await states(world)).toEqual([['4821', 'OK_TO_PAY']]);
  });
  it('accepts whole dollars, and asks a person when there is no dollar sign', async () => {
    const plain = 'Bluebird Haulage\nBill BH-1 for load 4821\nTrip price: $1,450\nFuel surcharge: $260\nTotal: $1,710';
    expect((await (await send(plain, proof('08'))).store.list('issues'))[0]).toMatchObject({ decision: { action: 'DISPUTE', overchargeCents: 2378 } });
    expect((await (await send(plain.replaceAll('$', ''), proof('08'))).store.list('issues'))[0]).toMatchObject({ state: 'NEEDS_PERSON', decision: { reason: 'AMOUNT_NOT_IN_DOCUMENT' } });
    expect(mayHoldBill('Trip 1450, fuel 260, total 1710')).toBe(true);
    expect(mayHoldBill('When will you pay load 4790?')).toBe(false);
  });
  it('asks a person when the company name is missing', async () => {
    expect((await states(await send(typedBill('12'), proof('12')))).map(([, state]) => state)).toEqual(['NEEDS_PERSON']);
  });
});

describe('several bills in one table', () => {
  const bill = (load: string, ...lines: string[]): NonNullable<ReadDocument['bill']> => ({
    carrierName: 'x', billNumber: `B-${load}`, loadNumbers: [load], total: '1.00', totalSourceText: lines.at(-1)!,
    charges: lines.slice(0, -1).map((sourceText) => ({ kind: 'TRIP', name: 'Trip', amount: '1.00', sourceText })),
  });
  it('holds bills it cannot separate, as one issue', async () => {
    const world = await makeWorld();
    const read = (load: string): ReadDocument => ({ document: 0, type: 'BILL', proof: null, bill: bill(load, 'Trip $5.00', 'Total $14.00') });
    world.reader.next = [{ kind: 'READ', reading: { documents: [read('4821'), read('4830')] } }];
    world.gmail.add('table', { body: 'Loads 4821 4830 Trip $5.00 Total $14.00' });
    await world.checkAll();
    expect(await world.store.list('issues')).toMatchObject([{ state: 'NEEDS_PERSON', decision: { reason: 'SEVERAL_LOADS' } }]);
  });
});
