import type { IssueDetail } from '../../../api/types';

const WHO = { YOU: 'You', AGENT: 'The agent', THEM: 'The trucking company' };

/** Every step of this bill, and whose job each one is. */
export function Steps({ bill }: { bill: IssueDetail }) {
  return (
    <ol className="steps" aria-label="Steps">
      {bill.steps.map(({ name, by, status }) => (
        <li key={name} className={status.toLowerCase()} aria-current={status === 'NOW' ? 'step' : undefined}>
          {name}{status === 'DONE' && <span className="hidden"> (done)</span>}
          <small>{WHO[by]}{status === 'NOW' && ', now'}</small>
        </li>
      ))}
    </ol>
  );
}
