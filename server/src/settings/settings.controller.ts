import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import { CurrentPerson, type Person } from '../auth/access.decorators.js';
import { JobsService } from '../jobs/jobs.service.js';
import { changeSettingsPipe, type Change } from './dto/change-settings.dto.js';
import { SettingsService } from './settings.service.js';

@Controller('api/settings')
export class SettingsController {
  constructor(
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  @Get()
  current() {
    return this.settings.withEmailCounts();
  }

  @Patch()
  async change(@Body(changeSettingsPipe) change: Change, @CurrentPerson() person: Person) {
    const before = await this.settings.current();
    const after = await this.settings.change(change, person.name);
    // Emails that waited for the end of the pause go out now.
    if (before.paused && !after.paused) void this.jobs.soon();
    return after;
  }
}
