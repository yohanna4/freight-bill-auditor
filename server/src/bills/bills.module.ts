import { Module } from '@nestjs/common';
import { GmailModule } from '../gmail/gmail.module.js';
import { DisputesModule } from '../disputes/disputes.module.js';
import { IssuesModule } from '../issues/issues.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { RepliesModule } from '../replies/replies.module.js';
import { BillsController } from './bills.controller.js';
import { BillsService } from './bills.service.js';

/** What the screens show about a bill, and what a person decides there. */
@Module({ imports: [IssuesModule, DisputesModule, RepliesModule, PricesModule, GmailModule, JobsModule], controllers: [BillsController], providers: [BillsService] })
export class BillsModule {}
