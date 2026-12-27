import { Controller, Get, Header, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { CurrentPerson, Public, type Person } from '../auth/access.decorators.js';
import { CONFIG, type Config } from '../config/config.js';
import { AGENT_SIGN_IN, TRUCKING_SIGN_IN, TRUCKING_STATE, type GmailSignIn } from './gmail-sign-in.service.js';

const RESULT_TEXT = {
  CONNECTED: 'Gmail is connected. You can close this page.',
  EXPIRED: 'This sign-in has expired or was already used. Please start again.',
  WRONG_ACCOUNT: 'This is not the expected Gmail account. Please start again and choose the right account.',
  NOT_ALLOWED: 'Gmail access was not allowed. Please start again and tick the Gmail permission.',
} as const;

@Controller('api/gmail')
export class GmailController {
  constructor(
    @Inject(AGENT_SIGN_IN) private readonly agent: GmailSignIn,
    @Inject(TRUCKING_SIGN_IN) private readonly trucking: GmailSignIn,
    @Inject(CONFIG) private readonly config: Pick<Config, 'demoEmails'>,
  ) {}

  @Post('connect')
  @HttpCode(200)
  async connect(@CurrentPerson() person: Person) {
    return { url: await this.agent.start(person.email) };
  }

  /** Google sends the browser here. The one-time state proves that the sign-in was started by us. */
  @Public()
  @Get('callback')
  @Header('content-type', 'text/plain; charset=utf-8')
  @Header('referrer-policy', 'no-referrer')
  @Header('cache-control', 'no-store')
  async callback(@Query('code') code?: unknown, @Query('state') state?: unknown) {
    if (typeof state !== 'string' || typeof code !== 'string') return RESULT_TEXT.NOT_ALLOWED;
    const isTrucking = state.startsWith(TRUCKING_STATE);
    if (isTrucking && !this.config.demoEmails) return RESULT_TEXT.EXPIRED;
    return RESULT_TEXT[await (isTrucking ? this.trucking : this.agent).finish(code, state)];
  }
}
