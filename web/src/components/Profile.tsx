import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut } from 'lucide-react';
import type { Person } from '../lib/sign-in';

/** Who is signed in, with a small menu to sign out. */
export function Profile({ person, signOut }: { person: Person; signOut: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="profile" ref={box}>
      <button ref={button} aria-expanded={open} aria-label={`Your account: ${person.name}`} onClick={() => setOpen(!open)}>
        <span className="initial">{person.name.charAt(0).toUpperCase()}</span><span className="name">{person.name}</span><ChevronDown />
      </button>
      {open && <div className="card menu"><span className="soft">{person.email}</span><button className="btn" onClick={signOut}><LogOut />Sign out</button></div>}
    </div>
  );
}
