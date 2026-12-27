/**
 * The real server and screens with the 20 sample bills, kept in memory. No Gmail,
 * no Gemini and no database: npm run demo. The only sign-in is the word "demo",
 * and it listens only on this computer.
 */
import { randomBytes } from 'node:crypto';
import { demoAnswers } from '../samples/demo-texts.js';
import { otherEmails } from '../samples/other-emails.js';
import { samples } from '../samples/samples.js';
import type { VerifyToken } from '../src/auth/auth.guard.js';
import { makeApp } from './app.js';
import { makeWorld } from './world.js';

const world = await makeWorld();
// The last bill waits, so Check now has something to show.
for (const sample of samples.slice(0, -1)) world.gmail.addSample(sample);
for (const { id, subject, body, file } of otherEmails) if (!file) world.gmail.add(id, { subject, body });
await world.checkAll();
// From here on everything happens in real time.
Object.defineProperty(world.clock, 'now', { get: () => new Date() });
world.gmail.arrives = () => Date.now();
world.gmail.addSample(samples.at(-1)!);
const pause = () => new Promise((done) => setTimeout(done, 4000));
const [read, since] = [world.reader.read.bind(world.reader), world.gmail.since.bind(world.gmail)];
world.reader.read = async (documents, points) => {
  await pause();
  const answer = demoAnswers.find(({ words }) => documents[0]!.text.includes(words));
  world.reader.replies = answer ? [{ points: answer.points }] : [];
  return read(documents, points);
};
world.gmail.since = (position) => pause().then(() => since(position));
await world.store.put('gmail', 'trucking', { address: 'trucking.company@example.com', encryptedRefreshToken: 'x', historyId: null, status: 'CONNECTED' });
const verify: VerifyToken = async (token) => (token === 'demo' ? { email: 'demo@example.com', email_verified: true, name: 'Demo user' } : Promise.reject(new Error('no')));
const app = await makeApp(world, verify, { allowedEmails: ['demo@example.com'], jobSecret: randomBytes(32).toString('hex'), demoEmails: true });
await app.listen(3100, '127.0.0.1');
console.info('Demo server with sample bills on port 3100');
