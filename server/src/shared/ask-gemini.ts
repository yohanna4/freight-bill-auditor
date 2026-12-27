export type Unavailable = { kind: 'UNAVAILABLE'; reason: 'TIMEOUT' | 'NO_CONNECTION' | 'LIMIT_REACHED' | 'BUSY' };
export type GeminiAnswer = { kind: 'ANSWER'; json: string } | { kind: 'BAD_ANSWER' } | Unavailable;

export interface GeminiAccess {
  apiKey: string;
  model: string;
}

/** Sends text and gets JSON text back. No tools are given, so Gemini cannot take any action. */
export async function askGemini(
  { apiKey, model }: GeminiAccess,
  question: { instructions: string; content: string; schema: unknown; timeoutMs: number },
): Promise<GeminiAnswer> {
  let response: Response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: question.instructions }] },
        contents: [{ role: 'user', parts: [{ text: question.content }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: question.schema,
          // These tasks need little thinking. The default is slower and uses more of the free limit.
          thinkingConfig: { thinkingLevel: 'low' },
        },
      }),
      signal: AbortSignal.timeout(question.timeoutMs),
    });
  } catch (error) {
    return { kind: 'UNAVAILABLE', reason: error instanceof Error && error.name === 'TimeoutError' ? 'TIMEOUT' : 'NO_CONNECTION' };
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 429) return { kind: 'UNAVAILABLE', reason: 'LIMIT_REACHED' };
    if (response.status >= 500) return { kind: 'UNAVAILABLE', reason: 'BUSY' };
    // A wrong key or model name is a setup mistake, so it must be seen and not retried quietly.
    throw new Error(`GEMINI_${response.status}`);
  }
  const answer = (await response.json()) as {
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  const candidate = answer.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') return { kind: 'BAD_ANSWER' };
  return { kind: 'ANSWER', json: (candidate.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? '').join('') };
}
