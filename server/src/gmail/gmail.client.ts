import { KEY_HEADER } from './mime.js';

export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { attachmentId?: string; data?: string; size?: number };
  parts?: GmailPart[];
}
export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate: string;
  payload?: GmailPart;
}

/** The agent's own mailbox. */
export const GMAIL = Symbol('Gmail');
/** The mailbox that plays the trucking company in a demo. */
export const TRUCKING_GMAIL = Symbol('TruckingGmail');

export interface Gmail {
  profile(): Promise<{ address: string; historyId: string }>;
  /** Inbox message IDs from the last 7 days. */
  recent(): Promise<string[]>;
  /** New message IDs since a position. null when Gmail no longer has that position. */
  since(historyId: string): Promise<{ ids: string[]; historyId: string } | null>;
  /** null when the message was deleted. */
  message(id: string): Promise<GmailMessage | null>;
  attachment(messageId: string, attachmentId: string): Promise<Uint8Array>;

  /** Every message in a conversation. Empty when it was deleted. */
  thread(threadId: string): Promise<Pick<GmailMessage, 'id' | 'labelIds' | 'internalDate'>[]>;
  createDraft(raw: string, threadId: string | null): Promise<string>;
  draftExists(draftId: string): Promise<boolean>;
  deleteDraft(draftId: string): Promise<void>;
  sendDraft(draftId: string): Promise<{ id: string; threadId: string }>;
  /** Finds an email that was sent, by the key in its header. */
  findSent(key: string, since: string): Promise<{ id: string; threadId: string } | null>;
}

/** Google no longer accepts the saved sign-in, so a person must connect Gmail again. */
export class ReconnectGmail extends Error {
  constructor() {
    super('GMAIL_RECONNECT');
  }
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailApi implements Gmail {
  constructor(private readonly accessToken: () => Promise<string>) {}

  private get<T>(path: string) {
    return this.call<T>('GET', path);
  }

  /** null means Gmail does not have it. Nothing is tried again here, because a second try could send twice. */
  private async call<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${await this.accessToken()}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 204) return {} as T;
    if (response.ok) return (await response.json()) as T;
    await response.body?.cancel();
    if (response.status === 404) return null;
    if (response.status === 401) throw new ReconnectGmail();
    throw new Error(`GMAIL_${response.status}`);
  }

  private async need<T>(path: string): Promise<T> {
    const found = await this.get<T>(path);
    if (found === null) throw new Error('GMAIL_404');
    return found;
  }

  async profile() {
    const { emailAddress, historyId } = await this.need<{ emailAddress: string; historyId: string }>('/profile');
    return { address: emailAddress.toLowerCase(), historyId };
  }

  async recent() {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ q: 'in:inbox newer_than:7d', maxResults: '100', ...(pageToken && { pageToken }) });
      const page = await this.need<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${query}`);
      ids.push(...(page.messages ?? []).map((message) => message.id));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return ids;
  }

  async since(historyId: string) {
    const ids = new Set<string>();
    let latest = historyId;
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ startHistoryId: historyId, historyTypes: 'messageAdded', maxResults: '100', ...(pageToken && { pageToken }) });
      const page = await this.get<{
        history?: { messagesAdded?: { message: { id: string } }[] }[];
        historyId: string;
        nextPageToken?: string;
      }>(`/history?${query}`);
      if (page === null) return null;
      for (const entry of page.history ?? []) for (const added of entry.messagesAdded ?? []) ids.add(added.message.id);
      latest = page.historyId;
      pageToken = page.nextPageToken;
    } while (pageToken);
    return { ids: [...ids], historyId: latest };
  }

  message(id: string) {
    return this.get<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`);
  }

  async attachment(messageId: string, attachmentId: string) {
    const { data } = await this.need<{ data: string }>(
      `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
    );
    return new Uint8Array(Buffer.from(data, 'base64url'));
  }

  async thread(threadId: string) {
    const found = await this.get<{ messages?: GmailMessage[] }>(`/threads/${encodeURIComponent(threadId)}?format=minimal`);
    return found?.messages ?? [];
  }

  async createDraft(raw: string, threadId: string | null) {
    const draft = await this.call<{ id: string }>('POST', '/drafts', { message: { raw, ...(threadId && { threadId }) } });
    if (!draft) throw new Error('GMAIL_404');
    return draft.id;
  }

  async draftExists(draftId: string) {
    return (await this.get(`/drafts/${encodeURIComponent(draftId)}?format=minimal`)) !== null;
  }

  async deleteDraft(draftId: string) {
    await this.call('DELETE', `/drafts/${encodeURIComponent(draftId)}`);
  }

  async sendDraft(draftId: string) {
    const sent = await this.call<{ id: string; threadId: string }>('POST', '/drafts/send', { id: draftId });
    if (!sent) throw new Error('GMAIL_404');
    return { id: sent.id, threadId: sent.threadId };
  }

  /** Sends one new email. Used only to play the trucking company in a demo. */
  async send(raw: string, threadId: string | null) {
    if (!(await this.call('POST', '/messages/send', { raw, ...(threadId && { threadId }) }))) throw new Error('GMAIL_404');
  }

  findSent(key: string, since: string) {
    return this.find('in:sent', key, since);
  }

  /** The same email in the mailbox of the person who received it. It may be in spam. */
  findReceived(key: string, since: string) {
    return this.find('in:anywhere', key, since);
  }

  private async find(where: string, key: string, since: string) {
    // A minute earlier, in case the two clocks differ.
    const after = Math.floor(Date.parse(since) / 1000) - 60;
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ q: `${where} after:${after}`, maxResults: '100', ...(pageToken && { pageToken }) });
      const page = await this.need<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${query}`);
      for (const { id } of page.messages ?? []) {
        const message = await this.get<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=${KEY_HEADER}`);
        const found = message?.payload?.headers?.some((item) => item.name.toLowerCase() === KEY_HEADER.toLowerCase() && item.value === key);
        if (message && found) return { id: message.id, threadId: message.threadId };
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return null;
  }
}
