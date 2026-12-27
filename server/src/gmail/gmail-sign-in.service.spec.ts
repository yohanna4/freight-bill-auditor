import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../../test/memory.store.js';
import { GmailSignIn } from './gmail-sign-in.service.js';

describe('connecting the trucking company', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps the two accounts apart, and refuses any other account', async () => {
    const store = new MemoryStore();
    const signIn = new GmailSignIn(store, {
      clientId: 'id', clientSecret: 's', redirectUri: 'http://localhost/cb', account: 'trucking', email: 'trucker@example.com', encryptionKey: randomBytes(32),
    }, () => new Date());
    let address = 'agent@example.com';
    vi.stubGlobal('fetch', async (url: string) => Response.json(url.includes('/token')
      ? { access_token: 'a', expires_in: 3600, refresh_token: 'private', scope: 'https://www.googleapis.com/auth/gmail.modify' } : { emailAddress: address, historyId: '1' }));
    const start = async () => new URL(await signIn.start('owner')).searchParams.get('state')!;
    const state = await start();
    expect(state).toMatch(/^trucking\./);
    expect(await signIn.finish('code', state)).toBe('WRONG_ACCOUNT');
    address = 'trucker@example.com';
    expect(await signIn.finish('code', await start())).toBe('CONNECTED');
    expect(await store.get('gmail', 'connection')).toBeNull();
    expect(JSON.stringify(await store.get('gmail', 'trucking'))).not.toContain('private');
  });
});
