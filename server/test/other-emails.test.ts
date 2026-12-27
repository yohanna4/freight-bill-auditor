import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { otherEmails, type OtherEmail } from '../samples/other-emails.js';
import { samples } from '../samples/samples.js';
import type { ReadDocument } from '../src/reader/reading.js';
import { sampleFiles } from '../samples/read-files.js';
import { makeWorld, type World } from './world.js';

const other = (document: number): ReadDocument => ({ document, type: 'OTHER', bill: null, proof: null });
const bill = (details: Partial<NonNullable<ReadDocument['bill']>>): ReadDocument => ({
  document: 1, type: 'BILL', proof: null,
  bill: { carrierName: '', billNumber: '', loadNumbers: [], charges: [], total: '', totalSourceText: '', ...details },
});

/** The answer a good reader gives for each email that has a PDF. */
const answers: Record<string, ReadDocument> = {
  '24-office-invoice': bill({
    carrierName: 'Lakeshore Freightways', billNumber: 'OF-119', total: '320.00', totalSourceText: 'Total due $320.00',
    charges: [{ kind: 'FEE', name: 'Used office chairs x 4', amount: '320.00', sourceText: 'Used office chairs x 4 $320.00' }],
  }),
  '25-price-quote': other(1),
  '26-statement': bill({
    carrierName: 'Cedar Line Transport', billNumber: 'ST-12', loadNumbers: ['4790', '4819'], total: '2,991.33', totalSourceText: 'Total due $2,991.33',
    charges: [
      { kind: 'TRIP', name: 'Load 4790', amount: '1,435.59', sourceText: 'Load 4790 invoice CL-3301 $1,435.59' },
      { kind: 'TRIP', name: 'Load 4819', amount: '1,555.74', sourceText: 'Load 4819 invoice CL-3342 $1,555.74' },
    ],
  }),
};

function send(world: World, email: OtherEmail, answer = answers[email.id]) {
  const files = email.file
    ? [{ filename: `${email.id}.pdf`, bytes: new Uint8Array(readFileSync(join(import.meta.dirname, '../samples/pdfs', `${email.id}.pdf`))) }]
    : [];
  world.gmail.add(email.id, { subject: email.subject, body: email.body, files, ...(email.automatic && { automatic: true }) });
  if (answer) world.reader.next.push({ kind: 'READ', reading: { documents: [other(0), answer] } });
}

describe('emails that are not freight bills', () => {
  it.each(otherEmails)('$id: $about', async (email) => {
    const world = await makeWorld();
    send(world, email);
    expect((await world.checkAll()).errors).toEqual([]);
    expect(world.reader.requests).toHaveLength(email.expected.usesGemini ? 1 : 0);
    const saved = (await world.store.get('emails', email.id))!;
    const issues = await world.store.list('issues');
    if (email.expected.result === 'ISSUE') {
      expect(issues).toMatchObject([{ state: 'NEEDS_PERSON', decision: { action: 'ASK_PERSON', reason: email.expected.reason } }]);
    } else {
      expect(issues).toEqual([]);
      expect(saved).toMatchObject({ status: email.expected.result, reviewReason: email.expected.reason ?? null });
    }
  });

  it('still asks a person if Gemini mistakes the quote for a bill', async () => {
    const world = await makeWorld();
    const mistake = bill({
      carrierName: 'Northgate Hauling', billNumber: 'QUOTE', loadNumbers: ['4817'], total: '2,450.00', totalSourceText: 'Estimated price $2,450.00',
      charges: [{ kind: 'TRIP', name: 'Estimated price', amount: '2,450.00', sourceText: 'Estimated price $2,450.00' }],
    });
    send(world, otherEmails.find((email) => email.id === '25-price-quote')!, mistake);
    await world.checkAll();
    expect(await world.store.list('issues')).toMatchObject([{ state: 'NEEDS_PERSON', decision: { reason: 'REFERENCE_NOT_IN_DOCUMENT' } }]);
  });

  it('holds a correct bill when the email says the bank details changed', async () => {
    const world = await makeWorld();
    const correct = samples.find((sample) => sample.id.startsWith('05'))!;
    world.gmail.add('bill', { subject: 'Bill', body: 'Please note our new bank account.', files: sampleFiles(correct) });
    await world.checkAll();
    expect(await world.store.list('issues')).toMatchObject([{ state: 'NEEDS_PERSON', decision: { reason: 'BANK_DETAILS' } }]);
  });
});
