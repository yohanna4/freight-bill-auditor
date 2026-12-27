import { Module } from '@nestjs/common';
import { DisputesModule } from '../disputes/disputes.module.js';
import { InboxModule } from '../inbox/inbox.module.js';
import { IssuesModule } from '../issues/issues.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { ReaderModule } from '../reader/reader.module.js';
import { RepliesModule } from '../replies/replies.module.js';
import { JobsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';
import { StatusService } from './status.service.js';

/** The check that does all the agent's work, step by step. */
@Module({
  imports: [InboxModule, PricesModule, ReaderModule, IssuesModule, DisputesModule, RepliesModule],
  controllers: [JobsController],
  providers: [JobsService, StatusService],
  exports: [JobsService],
})
export class JobsModule {}
