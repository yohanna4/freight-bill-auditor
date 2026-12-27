import { Global, Module } from '@nestjs/common';
import { CLOCK, CONFIG, loadConfig } from './config.js';

/** Global, because almost every feature needs the settings from .env or the time. */
@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [CONFIG, CLOCK],
})
export class ConfigModule {}
