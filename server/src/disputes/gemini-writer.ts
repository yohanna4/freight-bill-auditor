import { askGemini, type GeminiAccess } from '../shared/ask-gemini.js';
import type { EmailPlan } from './email-text.js';

export const WRITER = Symbol('Writer');
export interface Writer {
  /** A text with placeholders, or null when there is none. The caller checks it. */
  write(plan: EmailPlan): Promise<string | null>;
}

const INSTRUCTIONS = `You write one short, polite business email from a company to a trucking company about a freight bill.

Write placeholders such as {{load}} where a fact belongs. A program replaces them later.
- Use only the placeholders you are given. Use each required one exactly once.
- Put {{problems}} alone on its own line. It becomes the full list of problems, so do not describe them.
- Never write a number, an amount, a date or a number word yourself.
- Do not promise payment, set a deadline, threaten, or guess why a mistake happened.
- For purpose DISPUTE, ask for a corrected bill with the total {{agreed_total}}, and invite them to reply if they disagree.
- For purpose PROOF, ask only for the proof of delivery.
- For purpose CORRECTION, thank them for their reply and ask for a corrected bill with the total {{agreed_total}}.
- Start with a greeting to {{carrier}} and end with {{company}}. Use plain text and at most five short sentences.`;

const SCHEMA = { type: 'OBJECT', properties: { email: { type: 'STRING' } }, required: ['email'] };

/** Gemini never sees text from a bill here, only the purpose and the placeholder names. */
export class GeminiWriter implements Writer {
  constructor(private readonly access: GeminiAccess) {}

  async write({ kind, values, required, again }: EmailPlan): Promise<string | null> {
    const content = JSON.stringify({ purpose: kind, secondEmail: again, placeholders: Object.keys(values), required });
    const answer = await askGemini(this.access, { instructions: INSTRUCTIONS, content, schema: SCHEMA, timeoutMs: 30_000 });
    if (answer.kind !== 'ANSWER') return null;
    try {
      const { email } = JSON.parse(answer.json) as { email?: unknown };
      return typeof email === 'string' ? email.replaceAll('\r\n', '\n').trim() : null;
    } catch {
      return null;
    }
  }
}
