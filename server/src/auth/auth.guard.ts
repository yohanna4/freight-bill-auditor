import { Inject, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CONFIG, type Config } from '../config/config.js';
import { sameSecret } from '../shared/crypto.js';
import { ACCESS, type SignedInRequest } from './access.decorators.js';

export const VERIFY_TOKEN = Symbol('VerifyToken');
/** Checks a Firebase sign-in token. Throws when it is not valid. */
export type VerifyToken = (token: string) => Promise<{ email?: string | undefined; email_verified?: boolean | undefined; name?: string | undefined }>;

/** Runs before every request. A new address is protected unless it says otherwise. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: Pick<Config, 'allowedEmails' | 'jobSecret'>,
    @Inject(VERIFY_TOKEN) private readonly verify: VerifyToken,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<string | undefined>(ACCESS, [context.getHandler(), context.getClass()]);
    if (access === 'public') return true;
    const request = context.switchToHttp().getRequest<SignedInRequest>();
    const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    if (access === 'job') {
      if (sameSecret(token, this.config.jobSecret)) return true;
      throw new UnauthorizedException();
    }
    const user = await this.verify(token).catch(() => null);
    const email = user?.email?.toLowerCase();
    if (!email || user?.email_verified !== true || !this.config.allowedEmails.includes(email)) throw new UnauthorizedException();
    request.person = { email, name: user.name ?? email };
    return true;
  }
}
