import { Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { IssueSummary } from '../../../api/types';
import { useWide } from '../../../hooks/use-wide';
import { BillCard } from './BillCard';

const STACKS = [
  { id: 'APPROVE', name: 'Approve email', about: 'Drafts ready to review', empty: 'New drafts show here.' },
  { id: 'DECIDE', name: 'Decide', about: 'Needs your decision', empty: 'Bills the agent cannot settle show here.' },
  { id: 'WORKING', name: 'In progress', about: 'With the agent', empty: 'Bills the agent is working on, or waiting for a reply, show here.' },
  { id: 'DONE', name: 'Done', about: 'Nothing left to do', empty: 'Finished bills show here.' },
] as const;
type Stack = (typeof STACKS)[number];

const stackOf = ({ group, task }: IssueSummary): Stack['id'] => (group === 'DONE' ? 'DONE' : group === 'AGENT' ? 'WORKING' : task === 'APPROVE' ? 'APPROVE' : 'DECIDE');

/**
 * Every bill, in a list for each kind of work. A wide window shows all lists.
 * A small one shows the list that was picked.
 */
export function Board({ items, others, otherCount }: { items: IssueSummary[]; others: ReactNode; otherCount: number }) {
  const wide = useWide();
  const [picked, setPicked] = useState<Stack['id'] | null>(null);
  const billsOf = (id: Stack['id']) => items.filter((issue) => stackOf(issue) === id);
  const first = STACKS.find(({ id }) => billsOf(id).length > 0 || (id === 'DECIDE' && otherCount > 0)) ?? STACKS[0];
  const open = STACKS.find(({ id }) => id === picked) ?? first;

  const name = ({ id, name }: Stack) => <><span>{name}</span><span className="count">{billsOf(id).length}</span></>;
  const column = (stack: Stack) => {
    const { id, name: title, about, empty } = stack;
    const bills = billsOf(id);
    const extra = id === 'DECIDE' && otherCount > 0;
    return (
      <section className="stack" key={id} aria-label={title}>
        <div className="stackhead">
          <h2>{name(stack)}</h2>
          <p className="soft">{extra ? `Bills and ${otherCount} other email${otherCount === 1 ? '' : 's'}` : about}</p>
        </div>
        <div className="scroll">
          {bills.length > 0 && <ul className="cards">{bills.map((issue) => <li key={issue.id}><BillCard issue={issue} /></li>)}</ul>}
          {bills.length === 0 && !extra && <div className="empty"><Check /><b>All clear</b><p>{empty}</p></div>}
          {extra && others}
        </div>
      </section>
    );
  };

  if (wide) return <div className="stacks">{STACKS.map(column)}</div>;
  return (
    <>
      <div className="tabs">
        {STACKS.map((stack) => <button className="card" key={stack.id} aria-pressed={stack === open} onClick={() => setPicked(stack.id)}>{name(stack)}</button>)}
      </div>
      {column(open)}
    </>
  );
}
