import { Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config.js';
import { GmailModule } from '../gmail/gmail.module.js';
import { DisputesService } from './disputes.service.js';
import { GeminiWriter, WRITER } from './gemini-writer.js';

@Module({
  imports: [GmailModule],
  providers: [
    DisputesService,
    { provide: WRITER, useFactory: (config: Config) => new GeminiWriter({ apiKey: config.geminiApiKey, model: config.geminiModel }), inject: [CONFIG] },
  ],
  exports: [DisputesService],
})
export class DisputesModule {}
