import { Module, type FactoryProvider } from '@nestjs/common';
import { CLOCK, CONFIG, type Clock, type Config } from '../config/config.js';
import { STORE, type Store } from '../store/store.js';
import { AGENT_SIGN_IN, GmailSignIn, TRUCKING_SIGN_IN } from './gmail-sign-in.service.js';
import { GMAIL, GmailApi, TRUCKING_GMAIL } from './gmail.client.js';
import { GmailController } from './gmail.controller.js';

const signIn = (provide: symbol, account: 'connection' | 'trucking', email: (config: Config) => string): FactoryProvider<GmailSignIn> => ({
  provide, inject: [STORE, CONFIG, CLOCK],
  useFactory: (store: Store, config: Config, now: Clock) =>
    new GmailSignIn(store, { ...config.google, account, email: email(config), encryptionKey: config.encryptionKey }, now),
});
const mailbox = (provide: symbol, from: symbol): FactoryProvider<GmailApi> => ({
  provide, inject: [from], useFactory: (account: GmailSignIn) => new GmailApi(account.accessToken),
});

/** Two accounts: the agent's, and the test one that plays the trucking company. */
@Module({
  controllers: [GmailController],
  providers: [
    signIn(AGENT_SIGN_IN, 'connection', (config) => config.agentEmail),
    signIn(TRUCKING_SIGN_IN, 'trucking', (config) => config.sendOnlyTo[0] ?? ''),
    mailbox(GMAIL, AGENT_SIGN_IN),
    mailbox(TRUCKING_GMAIL, TRUCKING_SIGN_IN),
  ],
  exports: [GMAIL, TRUCKING_GMAIL, AGENT_SIGN_IN, TRUCKING_SIGN_IN],
})
export class GmailModule {}
