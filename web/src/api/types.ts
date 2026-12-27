export type Choice = 'PAY_AGREED' | 'PAY_BILLED' | 'WRITE_EMAIL' | 'MORE_TIME' | 'WAS_SENT' | 'AGREED' | 'NOT_AGREED';

export interface IssueSummary {
  id: string;
  group: 'YOU' | 'AGENT' | 'DONE';
  title: string;
  carrierName: string;
  label: { text: string; tone: 'RED' | 'AMBER' | 'GREEN' | 'GRAY' };
  about: string;
  next: string;
  loadNumber: string | null;
  savedCents: number;
  updatedAt: string;
  nextAction: { kind: 'REMINDER' | 'PERSON'; at: string } | null;
  daysWaiting: number;
  task: 'APPROVE' | 'ANSWER' | 'DECIDE' | null;
  steps: { name: string; by: 'YOU' | 'AGENT' | 'THEM'; status: 'DONE' | 'NOW' | 'LATER' }[];
}
export interface EmailSummary {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
  reviewReason: 'UNKNOWN_SENDER' | 'SENDER_NOT_VERIFIED' | 'NOT_A_BILL' | 'BANK_DETAILS' | 'AFTER_FINISHED' | 'UNREADABLE_FILE' | null;
  /** kind is only there on a bill's own emails. */
  attachments: { filename: string; readable: boolean; kind?: 'BILL' | 'PROOF' | null }[];
}
/** canBeAbout: the open bills this email may answer, when the agent could not tell. */
export type ReviewEmail = EmailSummary & { canBeAbout: { id: string; title: string }[] };
export interface Fee {
  name: string;
  amountCents: number;
}
export interface NewPrice {
  pickupAt: string;
  tripPriceCents: number;
  /** null when fuel is part of the trip price. */
  fuel: { basePriceMills: number; milesPerGallonTenths: number; miles: number } | null;
  fees: Fee[];
}
export interface IssueDetail extends IssueSummary {
  version: number;
  state: string;
  agreedCents: number | null;
  billedCents: number | null;
  differenceCents: number | null;
  /** What a person should know that is not about one charge. */
  why: string[];
  /** reason: why this charge is wrong. null when it matches. */
  charges: { name: string; agreedCents: number; billedCents: number; differenceCents: number; reason: string | null }[] | null;
  billNumber: string | null;
  choices: Choice[];
  question: { text: string; quote: string; evidence: { filename: string; text: string | null; emailId: string; number: number }[] } | null;
  /** Set when nobody saved what was agreed for this load, so a person can enter it. */
  askPrice: { fees: Fee[] } | null;
  draft: { kind: 'DISPUTE' | 'PROOF' | 'CORRECTION' | 'REMINDER' | 'MORE_TIME'; to: string; subject: string; body: string; needsApproval: boolean; approvedBy: string | null } | null;
  resolution: { by: string; at: string } | null;
  /** used: the price at pickup, which this bill must use. included: fuel is part of the trip price. */
  source: { emailId: string; file: { number: number; filename: string } | null; several: boolean } | null;
  fuel: {
    latest: { priceMills: number; publishedAt: string } | null;
    used: { priceMills: number; publishedAt: string; ratePerMileMills: number; miles: number; amountCents: number } | null;
    included: boolean;
  };
  history: { at: string; by: string; what: string }[];
  emails: (Pick<EmailSummary, 'id' | 'from' | 'subject' | 'attachments'> & { bodyText: string; direction: 'IN' | 'OUT'; at: string })[];
}
export interface Settings {
  limitCents: number;
  automaticSending: boolean;
  paused: boolean;
  emailsDecided: number;
  emailsChanged: number;
}
export interface Doing {
  step: 'GETTING_EMAIL' | 'GETTING_PRICES' | 'READING' | 'COMPARING' | 'CHECKING_AGAIN' | 'WRITING' | 'SENDING';
  subject: string | null;
  position: number | null;
  of: number | null;
}
export interface Status {
  doing: Doing | null;
  lastRead: number;
  nextToRead: string | null;
  gmail: { status: 'CONNECTED' | 'RECONNECT' | 'NOT_CONNECTED'; address: string | null };
  lastCheckAt: string | null;
  lastErrors: string[];
  /** Far more bills than usual had numbers that could not be confirmed. */
  manyRejected: boolean;
  emailsWaitingToBeRead: number;
  oldestWaitingAt: string | null;
  /** True when the page that plays the trucking company is on. */
  demo: boolean;
}
export interface DemoEmail {
  id: string;
  title: string;
  /** null for a reply, which keeps the subject of the conversation. */
  subject: string | null;
  body: string;
  files: string[];
}
export interface DemoChoices {
  gmail: Status['gmail'];
  bills: DemoEmail[];
  replies: { issueId: string; title: string; received: { subject: string; body: string } | null; choices: DemoEmail[] }[];
}
export type CheckResult = { alreadyRunning: true } | { emailsSaved: number; emailsRead: number; moreToDo: boolean; errors: string[] };
