import { Module } from '@nestjs/common';
import { GmailModule } from '../gmail/gmail.module.js';
import { InboxService } from './inbox.service.js';

@Module({ imports: [GmailModule], providers: [InboxService], exports: [InboxService] })
export class InboxModule {}
