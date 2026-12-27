import { randomBytes } from 'node:crypto';
import type { Store } from '../store/store.js';
import { decrypt, encrypt, sha256 } from '../shared/crypto.js';
import { GmailApi, ReconnectGmail } from './gmail.client.js';

const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
/** Google sends both accounts back to one address, so the start of the state says which one it is. */
export const TRUCKING_STATE = 'trucking.';
const TEN_MINUTES = 600_000;

export const AGENT_SIGN_IN = Symbol('AgentSignIn');
export const TRUCKING_SIGN_IN = Symbol('TruckingSignIn');

export interface GmailSignInOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** The only account that may be connected. */
  email: string;
  /** The agent's own mailbox, or the one that plays the trucking company in a demo. */
  account: 'connection' | 'trucking';
  encryptionKey: Buffer;
}

export class GmailSignIn {
  private cached: { token: string; expiresAt: number; from: string } | null = null;

  constructor(
    private readonly store: Store,
    private readonly options: GmailSignInOptions,
    private readonly now: () => Date,
  ) {}

  /** Returns the Google page to open. The random state can be used once, within 10 minutes. */
  async start(startedBy: string): Promise<string> {
    const state = `${this.options.account === 'trucking' ? TRUCKING_STATE : ''}${randomBytes(32).toString('base64url')}`;
    const expiresAt = new Date(this.now().getTime() + TEN_MINUTES).toISOString();
    await this.store.put('signInRequests', sha256(state), { expiresAt, startedBy });
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: this.options.clientId, redirect_uri: this.options.redirectUri, response_type: 'code', scope: SCOPE,
      access_type: 'offline', prompt: 'consent', login_hint: this.options.email, state,
    })}`;
  }

  async finish(code: string, state: string): Promise<'CONNECTED' | 'EXPIRED' | 'WRONG_ACCOUNT' | 'NOT_ALLOWED'> {
    const id = sha256(state);
    const request = await this.store.transaction(async (transaction) => {
      const found = await transaction.get('signInRequests', id);
      if (found) transaction.remove('signInRequests', id);
      return found;
    });
    if (!request || Date.parse(request.expiresAt) < this.now().getTime()) return 'EXPIRED';

    const tokens = await this.token({ grant_type: 'authorization_code', code, redirect_uri: this.options.redirectUri });
    if (!tokens?.refresh_token || !tokens.scope?.split(' ').includes(SCOPE)) return 'NOT_ALLOWED';
    const { address } = await new GmailApi(async () => tokens.access_token).profile();
    if (address !== this.options.email) return 'WRONG_ACCOUNT';

    const before = await this.store.get('gmail', this.options.account);
    await this.store.put('gmail', this.options.account, {
      address,
      encryptedRefreshToken: encrypt(tokens.refresh_token, this.options.encryptionKey),
      historyId: before?.address === address ? before.historyId : null,
      status: 'CONNECTED',
    });
    this.cached = null;
    return 'CONNECTED';
  }

  accessToken = async (): Promise<string> => {
    const connection = await this.store.get('gmail', this.options.account);
    if (!connection) throw new Error('GMAIL_NOT_CONNECTED');
    const { encryptedRefreshToken: from } = connection;
    if (this.cached && this.cached.from === from && this.cached.expiresAt > this.now().getTime()) return this.cached.token;
    const tokens = await this.token({ grant_type: 'refresh_token', refresh_token: decrypt(from, this.options.encryptionKey) });
    if (!tokens) throw new ReconnectGmail();
    this.cached = { token: tokens.access_token, expiresAt: this.now().getTime() + (tokens.expires_in - 60) * 1000, from };
    return tokens.access_token;
  };

  /** null means Google refused the code or the saved sign-in. */
  private async token(fields: Record<string, string>) {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: this.options.clientId, client_secret: this.options.clientSecret, ...fields }),
      signal: AbortSignal.timeout(20_000),
    });
    const answer = (await response.json().catch(() => ({}))) as {
      access_token: string; expires_in: number; refresh_token?: string; scope?: string; error?: string;
    };
    if (response.ok) return answer;
    if (answer.error === 'invalid_grant') return null;
    throw new Error(`GOOGLE_SIGN_IN_${response.status}`);
  }
}
