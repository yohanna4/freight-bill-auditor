import { Inject, Injectable, NotFoundException, type CanActivate } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config.js';

@Injectable()
export class DemoOnGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: Pick<Config, 'demoEmails'>) {}

  canActivate(): boolean {
    if (!this.config.demoEmails) throw new NotFoundException();
    return true;
  }
}
