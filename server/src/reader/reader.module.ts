import { Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config.js';
import { GeminiReader, READER } from './gemini-reader.js';

@Module({
  providers: [{ provide: READER, useFactory: (config: Config) => new GeminiReader({ apiKey: config.geminiApiKey, model: config.geminiModel }), inject: [CONFIG] }],
  exports: [READER],
})
export class ReaderModule {}
