import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from './auth/access.decorators.js';
import { CONFIG, type Config } from './config/config.js';

@Controller('api')
export class AppController {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }

  /** Public values the browser needs for the Google sign-in. */
  @Public()
  @Get('app-config')
  appConfig() {
    const { project_id: projectId } = this.config.firebaseServiceAccount;
    return { apiKey: this.config.firebaseWebApiKey, authDomain: authDomain(this.config), projectId };
  }
}

export const authDomain = (config: Config) => `${config.firebaseServiceAccount.project_id}.firebaseapp.com`;
