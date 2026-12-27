import { extractText, getDocumentProxy } from 'unpdf';

const MAX_PAGES = 20;
const MAX_CHARACTERS = 60_000;

/** Returns null when a person has to look: a scan, a broken or locked file, or a very long document. */
export async function pdfText(bytes: Uint8Array): Promise<string | null> {
  try {
    const document = await getDocumentProxy(new Uint8Array(bytes));
    try {
      if (document.numPages > MAX_PAGES) return null;
      const { text } = await extractText(document, { mergePages: true });
      return text.trim() && text.length <= MAX_CHARACTERS ? text : null;
    } finally {
      await document.cleanup();
    }
  } catch {
    return null;
  }
}
