import { describe, expect, it } from 'vitest';
import prepared from '../../../../server/samples/demo-emails.json';
import { billGroups, replyGroups, splitTitle } from './scenarios';

const replies = prepared.replies.map((reply) => ({ ...reply, subject: null }));

describe('the groups of prepared emails', () => {
  it('hold every bill once, each in a named group', () => {
    const groups = billGroups(prepared.bills);
    expect(groups.flatMap(({ emails }) => emails.map(({ id }) => id)).sort()).toEqual(prepared.bills.map(({ id }) => id).sort());
    expect(groups.map(({ name }) => name)).not.toContain('More');
    expect(groups[0]!.emails.map(({ id }) => id)).toEqual(['08-fuel-and-fee', '02-correct', '03-duplicate']);
  });
  it('put the replies for the video first, and leave out an empty group', () => {
    expect(replyGroups(replies)[0]!.emails.map(({ id }) => id)).toEqual(['partly-agree', '27-corrected-with-fee']);
    expect(replyGroups(replies.filter(({ id }) => id === 'agree')).map(({ name }) => name)).toEqual(['Other replies']);
  });
  it('split a title into the load and what is special', () => {
    expect(splitTitle('Bill for load 4790: A correct bill')).toEqual({ load: 'Load 4790', what: 'A correct bill' });
    expect(splitTitle('A question')).toEqual({ load: null, what: 'A question' });
  });
});
