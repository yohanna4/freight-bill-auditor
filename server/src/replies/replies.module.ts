import { Module } from '@nestjs/common';
import { IssuesModule } from '../issues/issues.module.js';
import { EmailsController } from './emails.controller.js';
import { EmailsService } from './emails.service.js';
import { RepliesService } from './replies.service.js';

@Module({
  imports: [IssuesModule],
  controllers: [EmailsController],
  providers: [RepliesService, EmailsService],
  exports: [RepliesService],
})
export class RepliesModule {}
