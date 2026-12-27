import { ISSUE_ID } from '../../issues/states.js';
import { isRecord, ParsePipe } from '../../shared/parse.pipe.js';

export interface LinkEmailDto {
  issueId: string;
}
export const linkEmailPipe = new ParsePipe<LinkEmailDto>(
  (body) => (isRecord(body) && typeof body.issueId === 'string' && ISSUE_ID.test(body.issueId) ? { issueId: body.issueId } : null),
  'Send an issueId',
);
