import { useEffect, useState } from 'react';
import { parseLimit } from './parse-limit';

const shown = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

export function Limit({ cents, save, busy }: { cents: number; save: (cents: number) => void; busy: boolean }) {
  const [text, setText] = useState(shown(cents));
  useEffect(() => setText(shown(cents)), [cents]);
  const value = parseLimit(text);
  return (
    <form className="limit" onSubmit={(event) => { event.preventDefault(); if (value !== null) save(value); }}>
      <span aria-hidden="true">$</span>
      <input id="limit" inputMode="decimal" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} aria-invalid={value === null} aria-describedby="limit-help" />
      <button className="btn" disabled={busy || value === null || value === cents}>Save</button>
      {value === null && <span className="red" role="alert">Enter an amount from 0 to 10,000</span>}
    </form>
  );
}
