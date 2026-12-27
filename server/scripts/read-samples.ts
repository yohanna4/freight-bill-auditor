/**
 * Reads sample bills with the real Gemini, once each, and saves the answers so
 * the tests can use them. The number is the most requests it may use, and the
 * main example is read first: npm run samples:read -- 8
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { samples } from '../samples/samples.js';
import { sampleDocuments } from '../samples/read-files.js';
import { loadConfig } from '../src/config/config.js';
import { GeminiReader } from '../src/reader/gemini-reader.js';

const count = Number(process.argv[2]);
if (!Number.isInteger(count) || count < 1) {
  console.error('Say how many requests it may use, for example: npm run samples:read -- 8');
  process.exit(1);
}
const config = loadConfig();
const reader = new GeminiReader({ apiKey: config.geminiApiKey, model: config.geminiModel });
const folder = join(import.meta.dirname, '../samples/recorded');
mkdirSync(folder, { recursive: true });

let requests = 0;
const isMain = (id: string) => Number(id.startsWith('08'));
// Sample 3 is sample 2 with another number, so it is read last.
const isRepeat = (id: string) => Number(id.startsWith('03'));
const order = [...samples].sort((a, b) => isMain(b.id) - isMain(a.id) || isRepeat(a.id) - isRepeat(b.id));
for (const sample of order) {
  if (requests === count) break;
  const path = join(folder, `${sample.id}.json`);
  if (sample.bill.scanned || existsSync(path)) continue;
  requests += 1;
  const result = await reader.read(await sampleDocuments(sample));
  if (result.kind !== 'READ') {
    console.log(`${sample.id}: ${result.kind}${'reason' in result ? ` (${result.reason})` : ''}. Stopped after ${requests} requests. Run it again later to continue`);
    process.exit(1);
  }
  writeFileSync(path, `${JSON.stringify(result.reading, null, 2)}\n`);
  console.log(`${sample.id}: saved`);
}
console.log(`Used ${requests} Gemini requests`);
