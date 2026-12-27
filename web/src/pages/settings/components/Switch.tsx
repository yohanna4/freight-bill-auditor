export function Switch({ name, on, busy, change }: { name: string; on: boolean; busy: boolean; change: () => void }) {
  return <button className="sw" role="switch" aria-checked={on} aria-label={name} disabled={busy} onClick={change} />;
}
