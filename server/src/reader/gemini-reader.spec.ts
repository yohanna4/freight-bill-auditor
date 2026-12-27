import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiReader } from './gemini-reader.js';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('reading with Gemini', () => {
  const other = { document: 0, type: 'OTHER', bill: null, proof: null };
  const answerWith = (status: number, body: unknown) => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const reader = new GeminiReader({ apiKey: 'key-1', model: 'model-1' });
  const documents = [{ label: 'Email', text: 'Hi' }];
  it('keeps the key out of the address and gives Gemini no tools', async () => {
    const mock = answerWith(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'thinking', thought: true }, { text: JSON.stringify({ documents: [other] }) }] } }] });
    expect(await reader.read(documents)).toEqual({ kind: 'READ', reading: { documents: [other] } });
    const [url, request] = mock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain('key-1');
    expect(JSON.parse(request.body as string)).not.toHaveProperty('tools');
  });
  it('waits when it is busy, and refuses an answer that was cut short', async () => {
    const limited = answerWith(429, {});
    expect(await reader.read(documents)).toEqual({ kind: 'UNAVAILABLE', reason: 'LIMIT_REACHED' });
    expect(limited).toHaveBeenCalledTimes(1);
    answerWith(200, { candidates: [{ finishReason: 'MAX_TOKENS' }] });
    expect(await reader.read(documents)).toEqual({ kind: 'BAD_ANSWER' });
    answerWith(400, {});
    await expect(reader.read(documents)).rejects.toThrow('GEMINI_400');
  });
  it.each([[200, 'READ'], [503, 'UNAVAILABLE']])('tries once more when it is busy, and then gets %i', async (status, kind) => {
    vi.useFakeTimers();
    const answers = [new Response('{}', { status: 503 }), new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"documents":[]}' }] } }] }), { status })];
    const mock = vi.fn(async () => answers.shift()!);
    vi.stubGlobal('fetch', mock);
    const result = reader.read(documents);
    await vi.runAllTimersAsync();
    expect((await result).kind).toBe(kind);
    expect(mock).toHaveBeenCalledTimes(2);
  });
  it('uses one request for the documents and the reply together', async () => {
    const calls: { contents: { parts: { text: string }[] }[] }[] = [];
    vi.stubGlobal('fetch', async (_: string, options: RequestInit) => {
      calls.push(JSON.parse(options.body as string));
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"documents":[],"reply":{"kind":"UNCLEAR","points":[]}}' }] } }] });
    });
    const result = await new GeminiReader({ apiKey: 'k', model: 'm' }).read([{ label: 'Email', text: 'Hi' }], [{ key: 'secret-key', about: 'Fuel' }]);
    expect(result).toMatchObject({ kind: 'READ', reading: { reply: { kind: 'UNCLEAR' } } });
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.contents[0]!.parts[0]!.text)).toMatchObject({ points: [{ point: 0, about: 'Fuel' }], documents: [{ text: 'Hi' }] });
  });
});
