import { ISSUE_ID } from '../../issues/states.js';
import { isRecord, ParsePipe } from '../../shared/parse.pipe.js';

export interface SendDemoDto {
  id: string;
  /** Set for a reply: the bill it is about. */
  issueId: string | null;
}
export const sendDemoPipe = new ParsePipe<SendDemoDto>((body) => {
  if (!isRecord(body) || typeof body.id !== 'string') return null;
  if (body.issueId === undefined) return { id: body.id, issueId: null };
  return typeof body.issueId === 'string' && ISSUE_ID.test(body.issueId) ? { id: body.id, issueId: body.issueId } : null;
}, 'Send an id, and a valid issueId for a reply');
