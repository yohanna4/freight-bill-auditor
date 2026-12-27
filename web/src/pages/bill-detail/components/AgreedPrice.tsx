import { useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import type { IssueDetail } from '../../../api/types';
import { money } from '../../../lib/format';
import { parseNumber, withOffset } from '../../../lib/parse-number';
import { useDecision, type PanelProps } from './use-decision';

/** Shipping staff know what was agreed. With it, the agent can check the bill like any other. */
export function AgreedPrice(props: PanelProps & { ask: NonNullable<IssueDetail['askPrice']> }) {
  const { bill, ask, api } = props;
  const { busy, problem, save } = useDecision(props, 'There is no diesel price for that pickup time. Check the date.');
  const [form, setForm] = useState({ pickup: '', trip: '', base: '', mpg: '', miles: '' });
  const [fuel, setFuel] = useState<'INCLUDED' | 'EXTRA' | null>(null);
  const [fees, setFees] = useState<number[]>([]);
  const [tried, setTried] = useState(false);

  const read = {
    pickup: withOffset(form.pickup),
    trip: parseNumber(form.trip, 2) || null,
    base: parseNumber(form.base, 3),
    mpg: parseNumber(form.mpg, 1) || null,
    miles: parseNumber(form.miles, 0) || null,
  };
  const field = (name: keyof typeof form, label: string, help: string) => {
    const wrong = tried && read[name] === null;
    return (
      <label className="field">
        <span>{label}</span>
        <input type={name === 'pickup' ? 'datetime-local' : 'text'} inputMode={name === 'pickup' ? undefined : 'decimal'} autoComplete="off"
          value={form[name]} aria-invalid={wrong} onChange={(event) => setForm({ ...form, [name]: event.target.value })} />
        <small className={wrong ? 'red' : 'soft'}>{help}</small>
      </label>
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    const { pickup, trip, base, mpg, miles } = read;
    if (pickup === null || trip === null || fuel === null) return;
    const terms = fuel === 'INCLUDED' ? null : base === null || mpg === null || miles === null ? undefined : { basePriceMills: base, milesPerGallonTenths: mpg, miles };
    if (terms === undefined) return;
    void save(
      () => api.setPrice(bill.id, bill.version, { pickupAt: pickup, tripPriceCents: trip, fuel: terms, fees: fees.map((index) => ask.fees[index]!) }),
      (after) => (after.state === 'OK_TO_PAY' ? 'Saved. The bill is OK to pay' : after.state === 'WAITING_FOR_REPLY' ? 'Saved. The email was sent' : after.draft?.needsApproval ? 'Saved. The email is ready to read' : 'Saved. The bill was checked with this price'),
    );
  };
  return (
    <form className="part price" onSubmit={submit} noValidate>
      <h3>What did you agree for load {bill.loadNumber}?</h3>
      <p>Ask your shipping staff. The agent then checks the bill against it, and saves it with your name.</p>
      <div className="fields">
        {field('trip', 'Trip price', 'In dollars, such as 1,450.00')}
        {field('pickup', 'Pickup date and time', 'Decides which diesel price applies')}
      </div>
      <fieldset>
        <legend>How is fuel paid?</legend>
        <label><input type="radio" name="fuel" checked={fuel === 'INCLUDED'} onChange={() => setFuel('INCLUDED')} />Included in the trip price</label>
        <label><input type="radio" name="fuel" checked={fuel === 'EXTRA'} onChange={() => setFuel('EXTRA')} />Extra, by the diesel price</label>
        {tried && fuel === null && <small className="red">Choose one</small>}
      </fieldset>
      {fuel === 'EXTRA' && (
        <div className="fields three">
          {field('base', 'Base diesel price', 'Dollars a gallon, such as 2.50')}
          {field('mpg', 'Miles per gallon', 'Such as 6 or 6.5')}
          {field('miles', 'Trip miles', 'Whole miles, such as 620')}
        </div>
      )}
      {ask.fees.length > 0 && (
        <fieldset>
          <legend>Which fees on the bill did you agree to?</legend>
          {ask.fees.map((fee, index) => (
            <label key={index}>
              <input type="checkbox" checked={fees.includes(index)} onChange={() => setFees(fees.includes(index) ? fees.filter((item) => item !== index) : [...fees, index])} />
              {fee.name}, {money(fee.amountCents)}
            </label>
          ))}
        </fieldset>
      )}
      {problem}
      <div className="acts"><button className="btn main" disabled={busy}><Check />{busy ? 'Checking the bill…' : 'Save and check the bill'}</button></div>
    </form>
  );
}
