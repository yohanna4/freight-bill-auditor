import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import { CurrentPerson, type Person } from '../auth/access.decorators.js';
import { changeSettingsPipe, type Change } from './dto/change-settings.dto.js';
import { SettingsService } from './settings.service.js';

@Controller('api/settings')
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Get()
  current() {
    return this.settings.withEmailCounts();
  }

  @Patch()
  change(@Body(changeSettingsPipe) change: Change, @CurrentPerson() person: Person) {
    return this.settings.change(change, person.name);
  }
}
