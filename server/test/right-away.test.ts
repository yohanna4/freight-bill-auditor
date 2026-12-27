import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { samples } from '../samples/samples.js';
import { BillsService } from '../src/bills/bills.service.js';
import { JobsService } from '../src/jobs/jobs.service.js';
import { EmailsController } from '../src/replies/emails.controller.js';
import { SettingsController } from '../src/settings/settings.controller.js';
import { safeId } from '../src/store/store.js';
import { makeApp } from './app.js';
import { makeWorld, type World } from './world.js';

const OWNER = { name: 'Owner', email: 'owner@example.com' };
const main = samples.find(({ id }) => id.startsWith('08'))!;
let world: World;
let app: INestApplication;
let jobs: JobsService;

beforeEach(async () => {
  world = await makeWorld();
  app = await makeApp(world, async () => ({}), { allowedEmails: [OWNER.email], jobSecret: 'j'.repeat(40), demoEmails: false });
  jobs = app.get(JobsService);
  jobs.wait = () => new Promise((done) => { setTimeout(done, 5); });
});
afterEach(() => app.close());

const runs = async () => (await world.store.list('runs')).length;

describe('what a person does is carried on right away', () => {
  it('sends waiting emails when the pause ends, and starts nothing for another setting', async () => {
    await world.settings.change({ automaticSending: true, paused: true }, 'Owner');
    world.gmail.addSample(main);
    await world.checkAll();
    const [settings, before] = [app.get(SettingsController), await runs()];
    await settings.change({ limitCents: 30000 }, OWNER);
    expect([world.gmail.sent.length, await runs()]).toEqual([0, before]);
    await settings.change({ paused: false }, OWNER);
    await expect.poll(() => world.gmail.sent.length).toBe(1);
    await jobs.soon();
    expect(world.gmail.sent).toHaveLength(1);
  });

  it('reads an email as soon as it is linked to a bill', async () => {
    world.gmail.addSample(main);
    await world.checkAll();
    const [issue] = await world.store.list('issues');
    await world.disputes.approve(issue!.id, issue!.version, null, 'Owner');
    await world.check();
    world.gmail.add('lost', { threadId: 'other', subject: 'Hello', body: 'We will fix it.' });
    await world.checkAll();
    await app.get(EmailsController).link('lost', { issueId: issue!.id });
    await expect.poll(async () => (await world.store.get('emails', 'lost'))?.status).toBe('DONE');
  });

  it('writes the email of another bill that waited for the same price', async () => {
    const [correct, again] = ['02', '03'].map((start) => samples.find(({ id }) => id.startsWith(start))!);
    await world.store.transaction(async (transaction) => transaction.remove('loads', safeId(correct!.bill.loadNumber)));
    world.gmail.addSample(correct!);
    world.gmail.addSample(again!);
    await world.checkAll();
    // The person opened the second bill. The price shows that it is a duplicate, and that the first bill is too high.
    const second = (await world.store.get('issues', 'FB-102'))!;
    const price = { pickupAt: '2026-12-17T08:00:00-06:00', agreement: { tripPriceCents: 100000, fuel: { basePriceMills: 2500, milesPerGallonTenths: 60, miles: 610 }, fees: [] } };
    await app.get(BillsService).setPrice(second.id, second.version, price, 'Owner');
    await expect.poll(async () => (await world.store.list('outbox')).map(({ issueId }) => issueId)).toEqual(['FB-101']);
    expect((await world.store.get('issues', 'FB-102'))?.state).toBe('STOPPED');
  });

  it('follows a check that is running, once for many requests', async () => {
    const before = await runs();
    let finish = () => {};
    const running = jobs.alone(() => new Promise<void>((done) => { finish = done; }));
    await new Promise((done) => { setTimeout(done, 5); });
    const asked = Promise.all([jobs.soon(), jobs.soon(), jobs.soon()]);
    await new Promise((done) => { setTimeout(done, 20); });
    expect(await runs()).toBe(before);
    finish();
    await Promise.all([running, asked]);
    expect(await runs()).toBe(before + 1);
  });
});
