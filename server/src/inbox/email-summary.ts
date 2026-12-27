import type { EmailRecord } from '../store/records.js';

/** What the screens show about a received email. */
export const emailSummary = ({ id, from, subject, receivedAt, reviewReason, attachments }: EmailRecord) => ({
  id, from, subject, receivedAt, reviewReason, attachments: attachments.map(({ filename, text }) => ({ filename, readable: text !== null })),
});
