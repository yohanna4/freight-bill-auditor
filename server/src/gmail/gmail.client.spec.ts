import { afterEach, describe, expect, it, vi } from 'vitest';
import { GmailApi } from './gmail.client.js';
import { KEY_HEADER } from './mime.js';

afterEach(() => vi.unstubAllGlobals());

describe('the Gmail calls', () => {
  it('uses drafts, finds a sent email by its key, and never tries twice', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, { method = 'GET', body }: RequestInit) => {
      const path = decodeURIComponent(url.replace(/^.*\/users\/me/, ''));
      calls.push(`${method} ${path}`);
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (path === '/drafts') return Response.json({ id: 'd1', sent: body });
      if (path === '/drafts/send') return new Response('{}', { status: 500 });
      if (path.startsWith('/drafts/gone')) return new Response('{}', { status: 404 });
      if (path.startsWith('/messages?')) return Response.json({ messages: [{ id: 'm1' }, { id: 'm2' }] });
      const value = path.includes('m2') ? 'key' : 'other';
      return Response.json({ id: 'm2', threadId: 't2', payload: { headers: [{ name: KEY_HEADER, value }] } });
    });
    const gmail = new GmailApi(async () => 'token');
    expect(await gmail.createDraft('raw', 't')).toBe('d1');
    await expect(gmail.sendDraft('d1')).rejects.toThrow('GMAIL_500');
    expect(calls.filter((call) => call.includes('/send'))).toHaveLength(1);
    expect(await gmail.draftExists('gone')).toBe(false);
    await gmail.deleteDraft('d1');
    expect(await gmail.findSent('key', '2026-12-26T12:00:00Z')).toEqual({ id: 'm2', threadId: 't2' });
  });
});
