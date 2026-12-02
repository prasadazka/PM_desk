import type { Capability } from '@pm-desk/types';
import { ROLE_LABELS } from '@pm-desk/types';
import { NavLink, Outlet } from 'react-router-dom';

import { useAuth } from '../lib/auth';
import { Logo } from './Logo';
import { NotificationBell } from './NotificationBell';
import {
  BriefcaseIcon,
  FolderIcon,
  GridIcon,
  GroupIcon,
  KeyIcon,
  MoreIcon,
  PersonIcon,
  TicketIcon,
  RupeeIcon,
  SignOutIcon,
  WrenchIcon,
} from './icons';

interface NavItem {
  to: string;
  label: string;
  icon: (props: { size?: number }) => JSX.Element;
  capability?: Capability;
}

/**
 * The phone tab bar only has room for a few, so `primary` marks the ones that
 * stay there; the rest live in the sidebar on desktop and under More on a
 * phone.
 */
const NAV: (NavItem & { primary?: boolean })[] = [
  { to: '/', label: 'Dashboard', icon: GridIcon, primary: true },
  {
    to: '/projects',
    label: 'Projects',
    icon: FolderIcon,
    capability: 'project.read.own',
    primary: true,
  },
  {
    to: '/tickets',
    label: 'Tickets',
    icon: TicketIcon,
    capability: 'ticket.read',
    primary: true,
  },
  { to: '/budget', label: 'Budget', icon: RupeeIcon, capability: 'budget.view' },
  { to: '/maintenance', label: 'Maintenance', icon: WrenchIcon, capability: 'amc.read' },
  { to: '/clients', label: 'Clients', icon: BriefcaseIcon, capability: 'client.read' },
  // One person for People, a group for Teams. They used to be a group and
  // a document-looking list, which read as the wrong way round.
  { to: '/people', label: 'People', icon: PersonIcon, capability: 'user.read' },
  { to: '/teams', label: 'Teams', icon: GroupIcon, capability: 'team.read' },
  { to: '/account', label: 'Account', icon: KeyIcon },
];

export function AppShell() {
  const { user, logout, can } = useAuth();
  const items = NAV.filter((item) => !item.capability || can(item.capability));
  // Four tabs is what fits at 390px with a 44px target and a readable label;
  // the rest are reachable from Account.
  const tabs = items.filter((item) => item.primary);
  const initials = (user?.name ?? '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  return (
    <div className="min-h-screen">
      {/* Mobile top bar */}
      {/* Slightly tighter padding than the rest of the app, because the mark is
          37px tall and a sticky header is space a phone does not have. */}
      <header className="sticky top-0 z-30 flex items-center gap-2.5 border-b border-line bg-surface px-4 py-2.5 lg:hidden">
        <div className="min-w-0 flex-1">
          <Logo alt="AZKASHINE" />
          <p className="mt-0.5 truncate text-[12px] font-medium text-muted">
            {user ? `${user.name} · ${ROLE_LABELS[user.role]}` : ''}
          </p>
        </div>
        {/* Sign out is not here any more. It sat beside the bell, the same
            size and with no confirmation, so one slip of a thumb ended the
            session. It lives on the Account page, which More opens. */}
        <NotificationBell />
      </header>

      <div className="flex">
        {/* Desktop sidebar */}
        <aside
          data-testid="sidebar"
          className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 lg:flex"
        >
          <div className="px-3 pb-5">
            <div className="flex items-center justify-between gap-2">
              <Logo alt="AZKASHINE" />
              <NotificationBell />
            </div>
            {/* The mark names the company; this names the product, which is
                what people call it when they ask each other to check something. */}
            <p className="mt-2 font-display text-[13px] font-semibold text-muted">PM Desk</p>
          </div>

          <nav className="flex flex-col gap-0.5">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex h-10 items-center gap-2.5 rounded-field px-3 text-[13px] transition-colors ${
                    isActive
                      ? 'bg-accent-soft font-semibold text-accent'
                      : 'font-medium text-muted hover:bg-canvas hover:text-ink'
                  }`
                }
              >
                <item.icon size={17} />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="mt-auto border-t border-line pt-3">
            <NavLink
              to="/account"
              className="flex items-center gap-2.5 rounded-field px-2 py-2 hover:bg-canvas"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-field bg-ink text-xs font-semibold text-white">
                {initials || '—'}
              </span>
              <div className="min-w-0 flex-1 text-left">
                <p className="truncate text-[13px] font-semibold text-ink">{user?.name}</p>
                <p className="truncate text-[12px] font-medium text-muted">
                  {user ? ROLE_LABELS[user.role] : ''}
                </p>
              </div>
            </NavLink>
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-1 flex h-10 w-full items-center gap-2.5 rounded-field px-3 text-[13px] font-medium text-muted hover:bg-canvas hover:text-ink"
            >
              <SignOutIcon size={17} />
              Sign out
            </button>
          </div>
        </aside>

        {/* Content. Bottom padding clears the mobile tab bar. */}
        <main className="min-w-0 flex-1 pb-24 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile tab bar */}
      <nav
        data-testid="tabbar"
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-surface
                   px-2 pb-[max(10px,env(safe-area-inset-bottom))] pt-1.5 lg:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
      >
        {tabs.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `flex h-[52px] flex-col items-center justify-center gap-1 rounded-field ${
                isActive ? 'bg-accent-soft text-accent' : 'text-muted'
              }`
            }
          >
            <item.icon size={20} />
            <span className="text-[12px] font-semibold">{item.label}</span>
          </NavLink>
        ))}

        <NavLink
          to="/account"
          className={({ isActive }) =>
            `flex h-[52px] flex-col items-center justify-center gap-1 rounded-field ${
              isActive ? 'bg-accent-soft text-accent' : 'text-muted'
            }`
          }
        >
          <MoreIcon size={20} />
          <span className="text-[12px] font-semibold">More</span>
        </NavLink>
      </nav>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: JSX.Element;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3 px-4 pt-5 lg:px-6 lg:pt-6">
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-bold -tracking-[0.5px] lg:text-[21px]">{title}</h1>
        {subtitle ? (
          <p className="mt-1 text-xs font-medium text-muted">{subtitle}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
