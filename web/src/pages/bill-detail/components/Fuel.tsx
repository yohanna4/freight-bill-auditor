import type { IssueDetail } from '../../../api/types';
import { mills, money, shortDay } from '../../../lib/format';

/** How the agreed fuel was calculated, with the newest diesel price beside the one this bill must use. */
export function Fuel({ fuel: { latest, used, included } }: { fuel: IssueDetail['fuel'] }) {
  if (!latest && !used) return null;
  return (
    <div className="fuel">
      <dl>
        {used && <div><dt>Price at pickup</dt><dd>{mills(used.priceMills)} a gallon<small>US average, out {shortDay(used.publishedAt)}</small></dd></div>}
        {used && <div><dt>Agreed fuel</dt><dd>{money(used.amountCents)}<small>{mills(used.ratePerMileMills)} a mile × {used.miles} miles</small></dd></div>}
        {latest && <div><dt>Latest price</dt><dd>{mills(latest.priceMills)} a gallon<small>US average, out {shortDay(latest.publishedAt)}</small></dd></div>}
      </dl>
      {used && latest && used.publishedAt !== latest.publishedAt && <p>This bill uses the price at pickup, not the latest one.</p>}
      {included && <p>Fuel is part of the agreed trip price, so the diesel price does not change this bill.</p>}
    </div>
  );
}
