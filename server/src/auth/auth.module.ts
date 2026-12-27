import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { getAuth } from 'firebase-admin/auth';
import { CONFIG, type Config } from '../config/config.js';
import { firebaseApp } from '../store/firebase.js';
import { AuthGuard, VERIFY_TOKEN, type VerifyToken } from './auth.guard.js';

/** Protects every address in the app, not only this module's. */
@Module({
  providers: [
    { provide: VERIFY_TOKEN, useFactory: (config: Config): VerifyToken => (token) => getAuth(firebaseApp(config)).verifyIdToken(token, true), inject: [CONFIG] },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AuthModule {}
