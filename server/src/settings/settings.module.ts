import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

@Module({ imports: [JobsModule], controllers: [SettingsController], providers: [SettingsService] })
export class SettingsModule {}
