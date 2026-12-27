import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { samples } from '../samples/samples.js';
import { sampleDocuments } from '../samples/read-files.js';
import { parseReading } from '../src/reader/reading.js';
import { makeWorld, type World } from './world.js';

const recordedPath = (id: string) => join(import.meta.dirname, '../samples/recorded', `${id}.json`);

/** Sends the samples through the whole pipeline. Each reading is a stand-in, or Gemini's saved answer. */
function checkSamples(list: typeof samples, useRecorded: boolean) {
  let world: World;
  beforeAll(async () => {
    world = await makeWorld();
    for (const sample of list) world.gmail.addSample(sample);
    if (useRecorded) {
      for (const sample of list) {
        if (!existsSync(recordedPath(sample.id))) continue;
        const reading = parseReading(readFileSync(recordedPath(sample.id), 'utf8'), (await sampleDocuments(sample)).length);
        world.reader.saved.set(sample.id, reading ? { kind: 'READ', reading } : { kind: 'BAD_ANSWER' });
      }
    }
    const run = await world.checkAll();
    expect(run.errors).toEqual([]);
  });

  it.each(list)('$id: $about', async ({ id, expected }) => {
    const email = await world.store.get('emails', id);
    expect(email).toMatchObject({ status: 'DONE', issueIds: [expected.issue] });
    const bill = (await world.store.list('bills', { emailId: id }))[0];
    const issue = (await world.store.get('issues', expected.issue))!;
    // Sample 9 is replaced by sample 10, so its own result is found in the history.
    const later = list.filter((other) => other.expected.issue === expected.issue).at(-1)!.id !== id;
    if (later && issue.billId !== bill?.id) {
      expect(bill?.status).toBe('REPLACED');
      const history = await world.store.list('events', { issueId: issue.id });
      expect(history.map((event) => event.to)).toContain(expected.state);
      return;
    }
    expect(issue.state).toBe(expected.state);
    expect(issue.decision).toMatchObject({
      action: expected.action,
      ...(expected.reason && { reason: expected.reason }),
      ...(expected.overchargeCents && { overchargeCents: expected.overchargeCents }),
    });
    const fuel = issue.findings.find((finding) => finding.type === 'FUEL_WRONG');
    if (fuel?.type === 'FUEL_WRONG' && issue.state === 'EMAIL_READY') expect(fuel.cause).toBe(expected.cause ?? null);
  });

  it('makes one issue for each different bill, and none is missing', async () => {
    expect(new Set((await world.store.list('issues')).map((issue) => issue.id))).toEqual(new Set(list.map((s) => s.expected.issue)));
  });
}

describe('20 sample bills, read by a stand-in for Gemini', () => {
  expect(samples).toHaveLength(20);
  checkSamples(samples, false);
});

const recorded = samples.filter(({ id }) => existsSync(recordedPath(id)));
describe.skipIf(recorded.length === 0)(`${recorded.length} of the 20 read by the real Gemini, from its saved answers`, () => checkSamples(samples, true));
