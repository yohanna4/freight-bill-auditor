import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { setUpApp } from '../src/app.setup.js';
import { VERIFY_TOKEN, type VerifyToken } from '../src/auth/auth.guard.js';
import { CLOCK, CONFIG, type Config } from '../src/config/config.js';
import { WRITER } from '../src/disputes/gemini-writer.js';
import { GMAIL, TRUCKING_GMAIL } from '../src/gmail/gmail.client.js';
import { FETCH_PRICES } from '../src/prices/eia.client.js';
import { READER } from '../src/reader/gemini-reader.js';
import { STORE } from '../src/store/store.js';
import { FakeTrucker, TRUCKER, type World } from './world.js';

/** The real app with every module. Only Gmail, Gemini, EIA, Firebase and the clock are stand-ins. */
export async function makeApp(world: World, verify: VerifyToken, settings: Pick<Config, 'allowedEmails' | 'jobSecret' | 'demoEmails'>) {
  const config: Config = {
    port: 0, companyId: 'test', companyName: 'Miller Supply Co.', sendOnlyTo: [TRUCKER], agentEmail: 'agent@example.com',
    geminiApiKey: '', geminiModel: '', eiaApiKey: '', firebaseWebApiKey: 'public', encryptionKey: randomBytes(32),
    google: { clientId: 'id', clientSecret: 'secret', redirectUri: 'http://localhost/cb' },
    firebaseServiceAccount: { project_id: 'app', client_email: '', private_key: '' }, ...settings,
  };
  const stand = (await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CONFIG).useValue(config)
    .overrideProvider(CLOCK).useValue(() => world.clock.now)
    .overrideProvider(STORE).useValue(world.store)
    .overrideProvider(VERIFY_TOKEN).useValue(verify)
    .overrideProvider(GMAIL).useValue(world.gmail)
    .overrideProvider(TRUCKING_GMAIL).useValue(new FakeTrucker(world.gmail))
    .overrideProvider(FETCH_PRICES).useValue(() => world.pricesFrom.fetch())
    .overrideProvider(READER).useValue(world.reader)
    .overrideProvider(WRITER).useValue(world.writer)
    .compile());
  const app = stand.createNestApplication<NestExpressApplication>({ logger: ['error', 'warn'] });
  setUpApp(app);
  return app;
}
