import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module.js';
import { EmailsController } from './emails.controller.js';
import { EmailsService } from './emails.service.js';
import { RepliesModule } from './replies.module.js';

/** Emails that a person looks at. Apart from RepliesModule, because the check uses that one and this one starts a check. */
@Module({ imports: [RepliesModule, JobsModule], controllers: [EmailsController], providers: [EmailsService] })
export class EmailsModule {}
