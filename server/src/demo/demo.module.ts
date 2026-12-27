import { Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config.js';
import { TRUCKING_GMAIL } from '../gmail/gmail.client.js';
import { GmailModule } from '../gmail/gmail.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { JobsService } from '../jobs/jobs.service.js';
import { STORE, type Store } from '../store/store.js';
import { loadDemoEmails } from './demo-emails.js';
import { DemoController } from './demo.controller.js';
import { DemoService, type TruckingGmail } from './demo.service.js';
import { PickUp } from './pick-up.service.js';
import { StartOver } from './start-over.service.js';

/** Plays the trucking company. Its addresses do not exist unless DEMO_EMAILS is on. */
@Module({
  imports: [GmailModule, JobsModule],
  controllers: [DemoController],
  providers: [
    StartOver,
    { provide: PickUp, useFactory: (jobs: JobsService) => new PickUp(jobs), inject: [JobsService] },
    {
      provide: DemoService, inject: [STORE, TRUCKING_GMAIL, CONFIG],
      useFactory: (store: Store, gmail: TruckingGmail, config: Config) => new DemoService(store, gmail, config.agentEmail, loadDemoEmails()),
    },
  ],
})
export class DemoModule {}
