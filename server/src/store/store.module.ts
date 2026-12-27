import { Global, Module } from '@nestjs/common';
import { CONFIG } from '../config/config.js';
import { openStore } from './firebase.js';
import { STORE } from './store.js';

/** Global, because every feature saves its records here. */
@Global()
@Module({
  providers: [{ provide: STORE, useFactory: openStore, inject: [CONFIG] }],
  exports: [STORE],
})
export class StoreModule {}
