import { randomBytes } from 'node:crypto';

export const KEY_HEADER = 'X-Freight-Bill-Email';

export interface Message {
  /** Finds the email again after a crash. null leaves it out. */
  key: string | null;
  to: string;
  subject: string;
  body: string;
  /** The Message-ID of the email this one answers. */
  inReplyTo: string | null;
  files?: { filename: string; bytes: Uint8Array }[];
}

/** A line break in a header would let a sender add headers of their own. */
const clean = (text: string) => text.replace(/[\p{C}\u2028\u2029]+/gu, ' ').trim();

function header(text: string): string {
  const value = clean(text);
  if (/^[\x20-\x7e]*$/.test(value) && value.length < 900 && !value.includes('=?')) return value;
  const words: string[] = [];
  let part = '';
  for (const letter of value) {
    if (Buffer.byteLength(part + letter) > 45) {
      words.push(part);
      part = '';
    }
    part += letter;
  }
  return [...words, part].map((word) => `=?UTF-8?B?${Buffer.from(word).toString('base64')}?=`).join('\r\n ');
}

export const isAddress = (text: string) => /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(text);
export const isMessageId = (text: string) => /^<[^<>\s\p{C}]{3,500}>$/u.test(text);

/** The whole email in the format Gmail expects. */
export function buildMessage({ key, to, subject, body, inReplyTo, files = [] }: Message): string {
  if (!isAddress(to) || (key !== null && !/^[\w-]+$/.test(key)) || files.some(({ filename }) => !/^[\w.-]+$/.test(filename))) throw new Error('BAD_EMAIL_HEADER');
  const reply = inReplyTo && isMessageId(inReplyTo) ? [`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`] : [];
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64').replace(/.{76}/g, '$&\r\n');
  const text = ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', base64(Buffer.from(body.replace(/\r?\n/g, '\r\n')))];
  const boundary = `part-${randomBytes(12).toString('hex')}`;
  const parts = files.flatMap(({ filename, bytes }) => [
    `--${boundary}`, 'Content-Type: application/pdf', `Content-Disposition: attachment; filename="${filename}"`, 'Content-Transfer-Encoding: base64', '', base64(bytes),
  ]);
  const lines = [
    `To: ${to}`, `Subject: ${header(subject)}`, ...reply, ...(key === null ? [] : [`${KEY_HEADER}: ${key}`]), 'MIME-Version: 1.0',
    ...(files.length === 0 ? text : [`Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, ...text, ...parts, `--${boundary}--`]),
  ];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

export const replySubject = (subject: string, load: string) => {
  const text = clean(subject).slice(0, 200);
  return !text ? `Bill for load ${clean(load).slice(0, 40)}` : /^re:/i.test(text) ? text : `Re: ${text}`;
};
