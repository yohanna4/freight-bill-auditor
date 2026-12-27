import { useEffect, useRef, type ReactNode } from 'react';

/** The heading of a screen. Names the browser tab, and tells screen readers that the page changed. */
export function Heading({ name, children }: { name: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${name} - Freight Bill Auditor`;
  }, [name]);
  useEffect(() => {
    // Never takes the focus away from something the person is using.
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);
  return <h1 ref={heading} tabIndex={-1}>{children}</h1>;
}
