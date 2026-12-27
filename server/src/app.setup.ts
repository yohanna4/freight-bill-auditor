import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { authDomain } from './app.controller.js';
import { CONFIG, type Config } from './config/config.js';

/** The built web app. Both are served from one address, so no other site needs access to the API. */
const WEB = join(import.meta.dirname, '../../web/dist');

/** Safety headers and the web app. The tests use the same setup. */
export function setUpApp(app: NestExpressApplication): void {
  const signIn = `https://${authDomain(app.get<Config>(CONFIG))}`;
  const policy = [
    "default-src 'self'", "script-src 'self' https://apis.google.com", `frame-src ${signIn}`, "img-src 'self' data:",
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
    "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
  ].join('; ');
  app.disable('x-powered-by');
  app.use((_: Request, response: Response, next: NextFunction) => {
    response.setHeader('Content-Security-Policy', policy);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    // Lets the Google sign-in window report back.
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  if (existsSync(WEB)) {
    app.useStaticAssets(WEB);
    // Every screen has its own address, so a refresh or a shared link must get the web app. The browser decides what to show.
    app.use(['/bills', '/settings', '/demo'], (_: Request, response: Response) => response.sendFile('index.html', { root: WEB }));
  }
}
