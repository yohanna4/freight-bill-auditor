import type { ComponentProps, MouseEvent } from 'react';
import { goTo } from '../hooks/use-path';

/** A link to another screen of this app. Opening it in a new tab still works as usual. */
export function Link({ href, ...rest }: ComponentProps<'a'> & { href: string }) {
  const open = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    goTo(href);
  };
  return <a href={href} onClick={open} {...rest} />;
}
