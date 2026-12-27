import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** One prepared email from the trucking company. Made by npm run samples:make. */
export interface DemoEmail {
  id: string;
  title: string;
  subject: string;
  /** {load} becomes the load number of the bill that the reply is about. */
  body: string;
  files: string[];
}
export interface DemoReply extends Omit<DemoEmail, 'subject'> {
  /** Only fits the bill for this load. null fits every bill. */
  load: string | null;
}

const FOLDER = join(import.meta.dirname, '../../samples');

export const loadDemoEmails = () =>
  JSON.parse(readFileSync(join(FOLDER, 'demo-emails.json'), 'utf8')) as { bills: DemoEmail[]; replies: DemoReply[] };

export const demoFile = (filename: string) => ({
  filename, bytes: new Uint8Array(readFileSync(join(FOLDER, 'pdfs', basename(filename)))),
});
