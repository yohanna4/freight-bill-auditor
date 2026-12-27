import type { Gmail, GmailMessage, GmailPart } from '../gmail/gmail.client.js';
import { pdfText } from './pdf.js';
import type { AttachmentRecord } from '../store/records.js';

const MAX_ATTACHMENTS = 20;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_BODY = 50_000;

export const headerOf = (message: GmailMessage, name: string) =>
  message.payload?.headers?.find((header) => header.name.toLowerCase() === name)?.value ?? '';

/** The address inside "Name <address>". Empty when it is not one clear address. */
export function senderAddress(message: GmailMessage): string {
  const from = headerOf(message, 'from');
  const bracketed = /^[^<>]*<([^<>\s@]+@[^<>\s@]+)>\s*$/.exec(from)?.[1];
  const plain = /^\s*([^<>\s@,]+@[^<>\s@,]+)\s*$/.exec(from)?.[1];
  return (bracketed ?? plain ?? '').toLowerCase();
}

/** Out-of-office and other automatic replies say so in a standard header. */
export function isAutomatic(message: GmailMessage): boolean {
  const value = headerOf(message, 'auto-submitted').trim().toLowerCase();
  return value !== '' && value !== 'no';
}

/**
 * True when Gmail confirmed that the email really came from the sender's domain.
 * Only the first result is used, because Gmail adds its own at the top and a
 * sender could write a fake one below it.
 */
export function senderVerified(message: GmailMessage): boolean {
  const domain = senderAddress(message).split('@')[1];
  // Comments and quoted text can hold anything the sender likes, so they are removed first.
  const result = headerOf(message, 'authentication-results').replace(/"[^"]*"/g, '').replace(/\([^()]*\)/g, '');
  const [server, ...checks] = result.split(';').map((part) => part.trim().toLowerCase());
  if (!domain || server !== 'mx.google.com') return false;
  return checks.some((check) => /^dmarc=pass\b/.test(check) && check.split(/\s+/).includes(`header.from=${domain}`));
}

/** The address of the email itself, needed to answer in the same conversation. */
export const messageIdOf = (message: GmailMessage): string | null => headerOf(message, 'message-id').trim() || null;

export const isIncoming = (message: Pick<GmailMessage, 'labelIds'>) => {
  const labels = message.labelIds ?? [];
  return labels.includes('INBOX') && !labels.includes('DRAFT') && !labels.includes('SENT');
};

function allParts(part: GmailPart | undefined): GmailPart[] {
  return part ? [part, ...(part.parts ?? []).flatMap(allParts)] : [];
}

const decode = (part: GmailPart) => Buffer.from(part.body?.data ?? '', 'base64url').toString('utf8');

export function bodyText(message: GmailMessage): string {
  const parts = allParts(message.payload).filter((part) => !part.filename);
  const plain = parts.find((part) => part.mimeType === 'text/plain');
  if (plain) return decode(plain).trim().slice(0, MAX_BODY);
  const html = parts.find((part) => part.mimeType === 'text/html');
  if (!html) return '';
  return decode(html)
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim().slice(0, MAX_BODY);
}

const attachmentParts = (message: GmailMessage) =>
  allParts(message.payload).filter((part) => {
    if (!part.filename) return false;
    // A logo in an email signature is an inline picture, not a document.
    const inline = part.headers?.some((header) => header.name.toLowerCase() === 'content-disposition' && /^\s*inline/i.test(header.value));
    return !(inline && part.mimeType?.startsWith('image/'));
  });

export const hasAttachment = (message: GmailMessage) => attachmentParts(message).length > 0;

const bytesOf = async (gmail: Gmail, message: GmailMessage, part: GmailPart) =>
  (part.body?.attachmentId
    ? gmail.attachment(message.id, part.body.attachmentId)
    : new Uint8Array(Buffer.from(part.body?.data ?? '', 'base64url')));

/** What the file really is, from its first bytes. The name and type in an email can say anything. */
function realType(bytes: Uint8Array): string | null {
  const start = Buffer.from(bytes.subarray(0, 8)).toString('latin1');
  if (start.startsWith('%PDF-')) return 'application/pdf';
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  return start.startsWith('\xff\xd8\xff') ? 'image/jpeg' : null;
}

/**
 * The original file, for a person to look at. null when it is gone. type is null when it is
 * not a PDF or a picture, or too big: such a file is never sent to the browser.
 */
export async function openAttachment(gmail: Gmail, message: GmailMessage, index: number): Promise<{ type: string | null; bytes: Uint8Array } | null> {
  const part = attachmentParts(message)[index];
  if (!part) return null;
  if ((part.body?.size ?? 0) > MAX_BYTES) return { type: null, bytes: new Uint8Array() };
  const bytes = await bytesOf(gmail, message, part);
  return { type: realType(bytes), bytes };
}

export async function readAttachments(gmail: Gmail, message: GmailMessage): Promise<AttachmentRecord[]> {
  const records: AttachmentRecord[] = [];
  for (const [index, part] of attachmentParts(message).entries()) {
    const filename = (part.filename ?? '').slice(0, 200);
    const isPdf = part.mimeType === 'application/pdf' || /\.pdf$/i.test(filename);
    let text: string | null = null;
    if (isPdf && index < MAX_ATTACHMENTS && (part.body?.size ?? 0) <= MAX_BYTES) {
      text = await pdfText(await bytesOf(gmail, message, part));
    }
    records.push({ filename, text });
  }
  return records;
}
export const subjectOf = (message: GmailMessage) => headerOf(message, 'subject').slice(0, 300);
