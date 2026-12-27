/** Opens Google's sign-in page for the agent's Gmail. The server must be running: npm run gmail:connect */
import { execFileSync } from 'node:child_process';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import { CONFIG, type Config } from '../src/config/config.js';
import { AGENT_SIGN_IN, type GmailSignIn } from '../src/gmail/gmail-sign-in.service.js';

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
const running = await fetch(`http://localhost:${app.get<Config>(CONFIG).port}/api/health`).then((response) => response.ok, () => false);
if (!running) {
  console.error('Start the server first, with: npm run dev');
  process.exit(1);
}
const url = await app.get<GmailSignIn>(AGENT_SIGN_IN, { strict: false }).start('setup on this computer');
execFileSync('open', [url]);
console.log('Your browser is opening. Choose the Freight Bill Agent account.');
process.exit(0);
