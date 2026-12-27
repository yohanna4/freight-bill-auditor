import { Module } from '@nestjs/common';
import { IssuesModule } from '../issues/issues.module.js';
import { RepliesService } from './replies.service.js';

@Module({
  imports: [IssuesModule],
  providers: [RepliesService],
  exports: [RepliesService],
})
export class RepliesModule {}
