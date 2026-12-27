import { Inbox, LayoutDashboard, Settings } from 'lucide-react';
import { Link } from './Link';

const PAGES = [
  { href: '/', name: 'Dashboard', Icon: LayoutDashboard },
  { href: '/bills', name: 'Review', Icon: Inbox },
  { href: '/settings', name: 'Settings', Icon: Settings },
];

/** The pages of the app: at the side on a large screen, and under the top bar on a small one. */
export function Menu({ path }: { path: string }) {
  const here = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  return (
    <nav className="menu-side" aria-label="Pages">
      {PAGES.map(({ href, name, Icon }) => <Link key={href} href={href} aria-current={here(href) ? 'page' : undefined}><Icon />{name}</Link>)}
    </nav>
  );
}
