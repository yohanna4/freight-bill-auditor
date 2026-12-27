import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { JobOnly } from '../auth/access.decorators.js';
import { JobsService } from './jobs.service.js';
import { StatusService } from './status.service.js';

@Controller()
export class JobsController {
  constructor(
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(StatusService) private readonly statuses: StatusService,
  ) {}

  @Post('api/check-now')
  @HttpCode(200)
  checkNow() {
    return this.jobs.run('PERSON');
  }

  @JobOnly()
  @Post('jobs/run')
  @HttpCode(200)
  scheduled() {
    return this.jobs.run('SCHEDULE');
  }

  /** What the agent is doing right now. The app asks every few seconds. */
  @Get('api/progress')
  async progress() {
    return { doing: await this.jobs.progress() };
  }

  @Get('api/status')
  status() {
    return this.statuses.current();
  }
}
