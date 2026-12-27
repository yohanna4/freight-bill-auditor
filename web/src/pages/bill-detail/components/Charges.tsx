import { Check } from 'lucide-react';
import type { IssueDetail } from '../../../api/types';
import { money } from '../../../lib/format';

/** Every charge, agreed beside billed. The box above already says why a charge is wrong. */
export function Charges({ bill, charges }: { bill: IssueDetail; charges: NonNullable<IssueDetail['charges']> }) {
  return (
    <table className="charges">
      <thead><tr><th scope="col">Charge</th><th scope="col">Agreed</th><th scope="col">Billed</th></tr></thead>
      <tbody>
        {charges.map((charge, index) => (
          <tr key={index} className={charge.reason ? 'wrong' : undefined}>
            <th scope="row">{charge.name}{!charge.reason && <><Check /><span className="hidden"> (matches)</span></>}</th>
            <td>{charge.agreedCents ? money(charge.agreedCents) : 'None'}</td>
            <td>{money(charge.billedCents)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th scope="row">Total</th><td>{money(bill.agreedCents ?? 0)}</td><td>{money(bill.billedCents ?? 0)}</td></tr></tfoot>
    </table>
  );
}
