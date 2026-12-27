import type { Agreement, Bill, Decision, DeliveryProof, DieselPrice, ExpectedCharges, Finding, PreviousBill } from '../audit/types.js';
import type { IssueState } from '../issues/states.js';
import type { Position } from '../issues/positions.js';
import type { Reading } from '../reader/reading.js';

export interface CarrierRecord {
  id: string;
  name: string;
  /** Lower case. Several sample companies can share one test address. */
  email: string;
}

export interface LoadRecord {
  loadNumber: string;
  carrierId: string;
  pickupAt: string;
  /** Every version is kept. The last one applies. */
  agreements: (Agreement & { savedAt: string; savedBy: string })[];
  proof: (DeliveryProof & { emailId: string }) | null;
  /** The person who entered this load in the app. Missing for loads that were there before. */
  addedBy?: string;
}

export interface AttachmentRecord {
  filename: string;
  /** null when no text could be read, for example in a scan or a photo. */
  text: string | null;
}

export type EmailStatus =
  | 'TO_READ'
  | 'DONE'
  /** Not something the agent can handle, so a person looks at it. */
  | 'REVIEW'
  | 'IGNORED';

export interface EmailRecord {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  receivedAt: string;
  bodyText: string;
  attachments: AttachmentRecord[];
  status: EmailStatus;
  reviewReason: 'UNKNOWN_SENDER' | 'SENDER_NOT_VERIFIED' | 'NOT_A_BILL' | 'BANK_DETAILS' | 'AFTER_FINISHED' | 'UNREADABLE_FILE' | null;
  /** Who marked it as looked at, if anyone. */
  seenBy: string | null;
  failedReads: number;
  /** Saved so that an email is never read twice. */
  reading: Reading | null;
  /** The issues this email answers. One reply can be about several bills. */
  replyTo: string[];
  issueIds: string[];
}

export interface BillRecord extends Bill {
  issueId: string;
  version: number;
  emailId: string;
  carrierName: string;
  status: PreviousBill['status'];
}

/** Why a person is needed, or was, when the bill itself is not the reason. */
export type Note = 'REJECTED' | 'SEND_UNCLEAR' | 'TWO_ROUNDS' | 'NO_ADDRESS' | 'WRITE_EMAIL' | 'MORE_TIME' | 'EVIDENCE' | 'UNCLEAR_REPLY' | 'NO_REPLY' | 'BANK_DETAILS';

export type OutgoingKind =
  | 'DISPUTE'
  | 'PROOF'
  /** They agree, so it thanks them and asks for the corrected bill. */
  | 'CORRECTION'
  | 'REMINDER'
  | 'MORE_TIME';
export type OutgoingStatus =
  /** Waiting for a person. */
  | 'DRAFT'
  /** Approved, or small enough to go out by itself. */
  | 'READY'
  | 'SENDING'
  | 'SENT'
  | 'CANCELLED'
  /** Sending was interrupted and a person must look in Gmail. */
  | 'UNCLEAR';

export interface OutgoingRecord {
  /** Made from the issue, the round and the type, so the same email cannot exist twice. */
  id: string;
  issueId: string;
  /** The issue version this email belongs to. After any other change, it is out of date. */
  issueVersion: number;
  round: number;
  kind: OutgoingKind;
  to: string;
  subject: string;
  body: string;
  writtenBy: 'GEMINI' | 'STANDARD_TEXT';
  edited: boolean;
  status: OutgoingStatus;
  automatic: boolean;
  approvedBy: string | null;
  /** Goes up when the content or approval changes, so an old draft is never sent. */
  revision: number;
  threadId: string | null;
  inReplyTo: string | null;
  answersMessageAt: string | null;
  gmailDraftId: string | null;
  gmailMessageId: string | null;
  sendingAt: string | null;
  sentAt: string | null;
  createdAt: string;
  /** The total this email asks for. */
  totalCents: number | null;
}

export interface IssueRecord {
  id: string;
  number: number;
  state: IssueState;
  title: string;
  carrierName: string;
  loadNumber: string | null;
  billId: string | null;
  decision: Decision | null;
  findings: Finding[];
  expected: ExpectedCharges | null;
  /** Set when a document in the email could not be read as text. */
  hasUnreadableDocument: boolean;
  emailIds: string[];
  note: Note | null;
  /** The latest email to the trucking company. */
  outgoingId: string | null;
  positions: Position[];
  lastReplyId: string | null;
  /** When the agent began to wait for a reply. Reminders count from here. */
  waitingSince: string | null;
  /** A person's decision about a held bill. amountCents is null when the amount was never confirmed. */
  resolution: { choice: 'PAY_AGREED' | 'PAY_BILLED'; amountCents: number | null; by: string; at: string } | null;
  /** Goes up with every change, so an old approval can be refused. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Never edited after it is written. */
export interface EventRecord {
  issueId: string;
  issueVersion: number;
  at: string;
  by: string;
  what: string;
  from: IssueState | null;
  to: IssueState;
  ruleVersion: string;
}

/** What a check is doing right now. */
export interface Doing {
  step: 'GETTING_EMAIL' | 'GETTING_PRICES' | 'READING' | 'COMPARING' | 'CHECKING_AGAIN' | 'WRITING' | 'SENDING';
  emailId: string | null;
  position: number | null;
  of: number | null;
}

export interface RunRecord {
  startedAt: string;
  finishedAt: string | null;
  doing: Doing | null;
  trigger: 'SCHEDULE' | 'PERSON' | 'DEMO';
  emailsSaved: number;
  emailsRead: number;
  issuesChecked: number;
  moreToDo: boolean;
  /** Short codes only. Never email text or tokens. */
  errors: string[];
}

export interface GmailState {
  address: string;
  encryptedRefreshToken: string;
  historyId: string | null;
  status: 'CONNECTED' | 'RECONNECT';
}

export interface Records {
  carriers: CarrierRecord;
  loads: LoadRecord;
  emails: EmailRecord;
  bills: BillRecord;
  issues: IssueRecord;
  outbox: OutgoingRecord;
  events: EventRecord;
  runs: RunRecord;
  dieselPrices: DieselPrice & { period: string };
  settings: { limitCents: number; automaticSending: boolean; paused: boolean; changedBy: string | null; changedAt: string | null };
  gmail: GmailState;
  signInRequests: { expiresAt: string; startedBy: string };
  counters: { next: number };
  locks: { owner: string; expiresAt: string };
  dieselChecks: { completeUntil: string };
}
