import type { TruckingGmail } from '../src/demo/demo.service.js';
import { DisputesService } from '../src/disputes/disputes.service.js';
import type { EmailPlan } from '../src/disputes/email-text.js';
import { KEY_HEADER } from '../src/gmail/mime.js';
import type { Writer } from '../src/disputes/gemini-writer.js';
import type { Gmail, GmailMessage } from '../src/gmail/gmail.client.js';
import { InboxService } from '../src/inbox/inbox.service.js';
import { IssuesService } from '../src/issues/issues.service.js';
import { JobsService, type RunResult } from '../src/jobs/jobs.service.js';
import { PricesService } from '../src/prices/prices.service.js';
import { type FetchWeeklyPrices } from '../src/prices/eia.client.js';
import type { Reader, ReadResult, ReplyPoint, TextDocument } from '../src/reader/gemini-reader.js';
import type { ReadDocument, ReadReply } from '../src/reader/reading.js';
import { RepliesService } from '../src/replies/replies.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { MemoryStore } from './memory.store.js';
import { safeId, type Store } from '../src/store/store.js';
import type { RunRecord } from '../src/store/records.js';
import { sampleFiles } from '../samples/read-files.js';
import { savedPrices } from '../samples/diesel-prices.js';
import { lateProof } from '../samples/demo-texts.js';
import { replySamples } from '../samples/replies.js';
import { carriers, loads, samples, type Sample } from '../samples/samples.js';

export const TRUCKER = 'trucking.company@example.com';
const GOOD_RESULT = 'mx.google.com; spf=pass smtp.mailfrom=example.com; dmarc=pass (p=NONE) header.from=example.com';

export const REAL_PRICES = savedPrices;

/** Reads back a raw email, to see exactly what would be sent. */
export function parseRaw(raw: string) {
  const [head = '', ...rest] = Buffer.from(raw, 'base64url').toString('utf8').split('\r\n\r\n');
  const headers = new Map(head.replace(/\r\n /g, ' ').split('\r\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
  return { headers, body: Buffer.from(rest.join(''), 'base64').toString('utf8').replaceAll('\r\n', '\n') };
}

/** Writes like Gemini would, with placeholders. */
export class FakeWriter implements Writer {
  plans: EmailPlan[] = [];
  next: (string | null)[] = [];

  async write(plan: EmailPlan) {
    this.plans.push(plan);
    if (this.next.length > 0) return this.next.shift()!;
    return plan.kind === 'DISPUTE'
      ? 'Hello {{carrier}},\n\nThank you for bill {{bill_number}} for load {{load}}. We found this:\n\n{{problems}}\n\nPlease send a corrected bill for {{agreed_total}}.\n\nKind regards,\n{{company}}'
      : 'Hello {{carrier}},\n\nWe are checking bill {{bill_number}} for load {{load}}.\n\n{{problems}}\n\nKind regards,\n{{company}}';
  }
}

export class FakeGmail implements Gmail {
  /** When a new email arrives. The demo uses the real time. */
  arrives = () => Date.parse('2026-12-26T09:00:00Z');
  drafts = new Map<string, { raw: string; threadId: string | null }>();
  sent: { id: string; threadId: string; raw: string }[] = [];
  private made = 0;
  messages = new Map<string, GmailMessage>();
  files = new Map<string, Uint8Array>();
  position = 1;
  oldestPosition = 1;
  failAfter = Infinity;
  private addedAt = new Map<string, number>();

  add(id: string, options: {
    from?: string; authentication?: string | null; subject?: string; body?: string; labels?: string[];
    automatic?: boolean; threadId?: string;
    files?: { filename: string; bytes: Uint8Array; mimeType?: string }[];
  } = {}) {
    this.position += 1;
    this.addedAt.set(id, this.position);
    const { authentication = GOOD_RESULT, files = [] } = options;
    this.messages.set(id, {
      id, threadId: options.threadId ?? `thread-${id}`, labelIds: options.labels ?? ['INBOX', 'UNREAD'],
      internalDate: String(this.arrives() + this.position),
      payload: {
        mimeType: 'multipart/mixed',
        headers: [
          ...(authentication === null ? [] : [{ name: 'Authentication-Results', value: authentication }]),
          { name: 'From', value: options.from ?? `Trucking Company <${TRUCKER}>` },
          ...(options.automatic ? [{ name: 'Auto-Submitted', value: 'auto-replied' }] : []),
          { name: 'Subject', value: options.subject ?? 'Hello' },
          { name: 'Message-ID', value: `<${id}@mail.example.com>` },
        ],
        parts: [
          { mimeType: 'text/plain', filename: '', body: { data: Buffer.from(options.body ?? 'Hello').toString('base64url') } },
          ...files.map(({ filename, bytes, mimeType = 'application/pdf' }) => {
            this.files.set(`${id}/${filename}`, bytes);
            return { mimeType, filename, body: { attachmentId: filename, size: bytes.length } };
          }),
        ],
      },
    });
  }

  async thread(threadId: string) {
    return [...this.messages.values()].filter((message) => message.threadId === threadId);
  }
  async createDraft(raw: string, threadId: string | null) {
    const id = `draft-${++this.made}`;
    this.drafts.set(id, { raw, threadId });
    return id;
  }
  async draftExists(id: string) {
    return this.drafts.has(id);
  }
  async deleteDraft(id: string) {
    this.drafts.delete(id);
  }
  async sendDraft(id: string) {
    const draft = this.drafts.get(id);
    if (!draft) throw new Error('GMAIL_404');
    this.drafts.delete(id);
    const sent = { id: `sent-${id}`, threadId: draft.threadId ?? `thread-${id}`, raw: draft.raw };
    this.sent.push(sent);
    return sent;
  }
  async findSent(key: string) {
    return this.sent.find(({ raw }) => parseRaw(raw).headers.get(KEY_HEADER) === key) ?? null;
  }

  addSample(sample: Sample) {
    this.add(sample.id, { subject: sample.subject, body: sample.body, files: sampleFiles(sample) });
  }

  async profile() {
    return { address: 'agent@example.com', historyId: String(this.position) };
  }
  async recent() {
    return [...this.messages.keys()];
  }
  async since(historyId: string) {
    if (Number(historyId) < this.oldestPosition) return null;
    return { ids: [...this.addedAt].filter(([, at]) => at > Number(historyId)).map(([id]) => id), historyId: String(this.position) };
  }
  async message(id: string) {
    if (this.failAfter-- <= 0) throw new Error('GMAIL_500');
    return this.messages.get(id) ?? null;
  }
  async attachment(messageId: string, attachmentId: string) {
    return this.files.get(`${messageId}/${attachmentId}`)!;
  }
}

/** Answers as a perfect reader would. It copies whole lines out of the real PDF text. */
export class FakeReader implements Reader {
  requests: TextDocument[][] = [];
  next: ReadResult[] = [];
  /** What Gemini would say about the next replies. A word of the problem, then the answer and the quote. */
  replies: { kind?: ReadReply['kind']; points?: Record<string, ['AGREES' | 'DISAGREES', string]> }[] = [];
  points: (ReplyPoint[] | undefined)[] = [];
  /** Gemini's real answers, saved earlier, by sample ID. */
  saved = new Map<string, ReadResult>();

  async read(documents: TextDocument[], points?: ReplyPoint[]): Promise<ReadResult> {
    this.requests.push(documents);
    this.points.push(points);
    const planned = this.next.shift();
    if (planned) return planned;
    if (points) return { kind: 'READ', reading: { documents: documents.flatMap((item, index) => this.readAll(item, index)), reply: this.readReply(points) } };
    const real = this.saved.get(documents[1]?.label.replace(/-(?:bill|proof)\.pdf$/, '') ?? '');
    if (real) return real;
    return { kind: 'READ', reading: { documents: documents.flatMap((item, index) => this.readAll(item, index)) } };
  }

  private readReply(points: ReplyPoint[]): ReadReply {
    const plan = this.replies.shift() ?? { kind: 'UNCLEAR' as const };
    return {
      kind: plan.kind ?? 'ANSWER',
      points: points.map(({ key, about }) => {
        const [answer, quote] = Object.entries(plan.points ?? {}).find(([word]) => about.includes(word))?.[1] ?? ['NOT_SAID' as const, ''];
        return { key, answer, quote };
      }),
    };
  }

  /** Bills typed in the email, written as typedBill does. */
  private readAll(item: TextDocument, document: number): ReadDocument[] {
    const typed = item.label === 'Email' ? [...item.text.matchAll(/^Bill (\S+) for load (\S+)\n((?:.+: \$?[\d,.]+\n)+?)(Total: \$?([\d,.]+))$/gm)] : [];
    if (typed.length === 0) return [this.readOne(item, document)];
    return typed.map(([, billNumber = '', load = '', lines = '', totalSourceText = '', total = '']) => ({
      document, type: 'BILL', proof: null,
      bill: {
        carrierName: carriers.find(({ name }) => item.text.includes(name))?.name ?? '', billNumber, loadNumbers: [load], total, totalSourceText,
        charges: lines.trim().split('\n').map((sourceText) => {
          const [name = '', amount = ''] = sourceText.split(': ');
          return { kind: /fuel/i.test(name) ? 'FUEL' as const : /trip|linehaul|freight|haul/i.test(name) ? 'TRIP' as const : 'FEE' as const, name, amount: amount.replace('$', ''), sourceText };
        }),
      },
    }));
  }

  private readOne({ label, text }: TextDocument, document: number): ReadDocument {
    const sample = [...samples, ...replySamples].find(({ id }) => label.startsWith(id));
    if (label === lateProof.filename) return { document, type: 'DELIVERY_PROOF', bill: null, proof: { loadNumber: lateProof.loadNumber, deliveredDate: lateProof.delivered } };
    const lineWith = (...words: string[]) =>
      text.split('\n').find((line) => words.every((word) => line.toLowerCase().includes(word.toLowerCase()))) ?? '';
    if (sample && label.endsWith('-bill.pdf')) {
      const { bill } = sample;
      const name = carriers.find(({ id }) => id === bill.carrierId)!.name;
      return {
        document, type: 'BILL', proof: null,
        bill: {
          carrierName: name, billNumber: bill.billNumber, loadNumbers: [bill.loadNumber],
          charges: bill.lines.map((line) => ({ ...line, sourceText: lineWith(line.name, line.amount) })),
          total: bill.total, totalSourceText: lineWith(bill.total),
        },
      };
    }
    if (sample?.proof && label.endsWith('-proof.pdf')) {
      return { document, type: 'DELIVERY_PROOF', bill: null, proof: { loadNumber: sample.proof.loadNumber, deliveredDate: sample.proof.delivered } };
    }
    return { document, type: 'OTHER', bill: null, proof: null };
  }
}

export async function makeWorld(options: { fetchPrices?: FetchWeeklyPrices; store?: Store } = {}) {
  const store: Store = options.store ?? new MemoryStore();
  const gmail = new FakeGmail();
  const reader = new FakeReader();
  const clock = { now: new Date('2026-12-26T12:00:00Z') };
  const now = () => clock.now;
  const pricesFrom = { fetch: options.fetchPrices ?? (async () => REAL_PRICES) };
  const prices = new PricesService(store, () => pricesFrom.fetch(), now);
  const issues = new IssuesService(store, prices, now);
  const writer = new FakeWriter();
  const disputes = new DisputesService(store, gmail, writer, { companyName: 'Miller Supply Co.', sendOnlyTo: [TRUCKER] }, now);
  const replies = new RepliesService(store, issues, now);
  const jobs = new JobsService(store, new InboxService(store, gmail), prices, reader, issues, disputes, replies, now);

  await store.put('gmail', 'connection', { address: 'agent@example.com', encryptedRefreshToken: 'x', historyId: null, status: 'CONNECTED' });
  for (const carrier of carriers) await store.put('carriers', carrier.id, { ...carrier, email: TRUCKER });
  for (const { agreement, ...load } of loads) {
    await store.put('loads', safeId(load.loadNumber), { ...load, agreements: [{ ...agreement, savedAt: '', savedBy: 'test' }], proof: null });
  }
  /** Runs one check. */
  const check = async (): Promise<RunRecord> => {
    const result: RunResult = await jobs.run('PERSON');
    if ('alreadyRunning' in result) throw new Error('already running');
    clock.now = new Date(clock.now.getTime() + 30 * 60_000);
    return result;
  };
  const checkAll = async () => {
    let run = await check();
    while (run.moreToDo) run = await check();
    return run;
  };
  const settings = new SettingsService(store, now);
  return { writer, disputes, replies, settings, store, gmail, reader, clock, jobs, issues, prices, pricesFrom, check, checkAll };
}
export type World = Awaited<ReturnType<typeof makeWorld>>;

/** The trucking company's mailbox. What it sends arrives in the agent's inbox. */
export class FakeTrucker implements TruckingGmail {
  sent: { to: string; subject: string; inReplyTo: string | null; files: string[] }[] = [];
  constructor(private readonly agent: FakeGmail) {}

  findReceived = (key: string) => this.agent.findSent(key);
  async message(id: string) {
    const sent = this.agent.sent.find((item) => item.id === id);
    if (!sent) return null;
    const headers = [{ name: 'Subject', value: parseRaw(sent.raw).headers.get('Subject')! }, { name: 'Message-ID', value: `<${id}@mail.example.com>` }];
    return { id, threadId: sent.threadId, internalDate: '0', payload: { headers } };
  }
  async send(raw: string, threadId: string | null) {
    const email = Buffer.from(raw, 'base64url').toString();
    const { headers } = parseRaw(raw);
    const boundary = /boundary="([^"]+)"/.exec(headers.get('Content-Type') ?? '')?.[1];
    const parts = (boundary ? email.split(`--${boundary}`).slice(1, -1) : [email]).map((part) => {
      const [head = '', content = ''] = part.trim().split('\r\n\r\n');
      return { filename: /filename="([^"]+)"/.exec(head)?.[1] ?? null, bytes: new Uint8Array(Buffer.from(content, 'base64')) };
    });
    const files = parts.flatMap(({ filename, bytes }) => (filename ? [{ filename, bytes }] : []));
    const id = `trucker-${this.sent.length + 1}`;
    this.sent.push({ to: headers.get('To')!, subject: headers.get('Subject')!, inReplyTo: headers.get('In-Reply-To') ?? null, files: files.map(({ filename }) => filename) });
    this.agent.add(id, { ...(threadId && { threadId }), subject: headers.get('Subject')!, body: Buffer.from(parts[0]!.bytes).toString(), files });
  }
}
