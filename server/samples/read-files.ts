import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pdfText } from '../src/inbox/pdf.js';
import type { TextDocument } from '../src/reader/gemini-reader.js';
import type { Sample } from './samples.js';

/** The PDF files that belong to a sample email: the bill, then the proof if there is one. */
export const sampleFiles = (sample: Sample) =>
  ['bill', 'proof']
    .map((kind) => ({ filename: `${sample.id}-${kind}.pdf`, path: join(import.meta.dirname, 'pdfs', `${sample.id}-${kind}.pdf`) }))
    .filter(({ path }) => existsSync(path))
    .map(({ filename, path }) => ({ filename, bytes: new Uint8Array(readFileSync(path)) }));

/** What Gemini receives for a sample, in the same form as for a real email. */
export async function sampleDocuments(sample: Sample): Promise<TextDocument[]> {
  const documents: TextDocument[] = [{ label: 'Email', text: `${sample.subject}\n${sample.body}` }];
  for (const { filename, bytes } of sampleFiles(sample)) {
    const text = await pdfText(bytes);
    if (text !== null) documents.push({ label: filename, text });
  }
  return documents;
}
