import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { BillsModule } from './bills/bills.module.js';
import { ConfigModule } from './config/config.module.js';
import { DemoModule } from './demo/demo.module.js';
import { GmailModule } from './gmail/gmail.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { EmailsModule } from './replies/emails.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { StoreModule } from './store/store.module.js';

@Module({
  imports: [
    // Used by every feature
    ConfigModule,
    StoreModule,
    AuthModule,

    // Features with addresses. They import the ones they need: issues, disputes, replies, inbox, reader and prices.
    BillsModule,
    EmailsModule,
    JobsModule,
    SettingsModule,
    GmailModule,
    DemoModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
