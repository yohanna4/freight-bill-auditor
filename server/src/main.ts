import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { setUpApp } from './app.setup.js';
import { CONFIG, type Config } from './config/config.js';

try {
  // Without abortOnError: false, Nest would stop before the message below is shown.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'], abortOnError: false });
  setUpApp(app);
  const { port } = app.get<Config>(CONFIG);
  await app.listen(port);
  console.info(`Freight bill auditor is running on port ${port}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The server could not start');
  process.exit(1);
}
