import type { Api } from '../../../api/client';
import type { IssueDetail } from '../../../api/types';
import { mills, money } from '../../../lib/format';
import { Activity } from './Activity';
import { Charges } from './Charges';
import { Fuel } from './Fuel';
import { OpenBill } from './OpenBill';

type Charge = NonNullable<IssueDetail['charges']>[number];

/** What is wrong with a charge, in the same soft colours as the list. The amount is left out when the title already says it. */
function Problem({ charge, bill }: { charge: Charge; bill: IssueDetail }) {
  const { agreedCents, billedCents, differenceCents } = charge;
  const [amount, text, tone] = !agreedCents ? [billedCents, 'not agreed', 'amber'] : differenceCents > 0 ? [differenceCents, 'too much', 'red'] : [differenceCents, 'too little', 'amber'];
  const words = bill.title.includes(money(amount)) ? text[0]!.toUpperCase() + text.slice(1) : `${money(amount)} ${text}`;
  return <span className={`label ${bill.group === 'DONE' ? 'gray' : tone}`}>{words}</span>;
}

/** Why the bill is right or wrong, in a few words. The bill is one click away, and the rest stays closed. */
export function Why({ bill, api, say }: { bill: IssueDetail; api: Api; say: (text: string) => void }) {
  const { charges, fuel, title } = bill;
  // The title, or the form that asks for the price, may already say it.
  const reasons = bill.askPrice ? [] : bill.why.map((text) => text.replace(`${title}.`, '').trim()).filter(Boolean);
  const wrong = charges?.filter(({ reason }) => reason) ?? [];
  const hasFuel = fuel.latest !== null || fuel.used !== null;
  return (
    <section className="card why">
      <h2>Why</h2>
      {reasons.length > 0 && <div className="reason">{reasons.map((text) => <p key={text}>{text}</p>)}</div>}
      {wrong.map((charge, index) => (
        <div className="reason" key={index}>
          <h3>{charge.name} <Problem charge={charge} bill={bill} /></h3>
          <p>{charge.reason}{charge.name === 'Fuel' && fuel.used && bill.group !== 'DONE' && ` Diesel was ${mills(fuel.used.priceMills)} a gallon at pickup.`}</p>
        </div>
      ))}
      <div className="opens"><OpenBill bill={bill} api={api} say={say} /></div>
      <Activity bill={bill} api={api} say={say} />
      {(charges || hasFuel) && (
        <details>
          <summary>{charges ? `All charges${hasFuel ? ' and diesel prices' : ''}` : 'Diesel price'}</summary>
          {charges && <Charges bill={bill} charges={charges} />}
          <Fuel fuel={fuel} />
        </details>
      )}
    </section>
  );
}
