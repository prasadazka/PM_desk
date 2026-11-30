import type { TeamSummary, UserSummary } from '@pm-desk/types';
import { ROLE_LABELS } from '@pm-desk/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { PageHeader } from '../components/AppShell';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

/**
 * Deliberately thin. Auth, people and teams are what exists so far, so this
 * shows those and says plainly what has not been built — no placeholder charts
 * standing in for data that does not exist yet.
 */
export function DashboardPage() {
  const { user, can } = useAuth();

  const usersQuery = useQuery({
    queryKey: ['users', 'active'],
    queryFn: () => api<UserSummary[]>('/users?status=active'),
    enabled: can('user.read'),
  });

  const teamsQuery = useQuery({
    queryKey: ['teams'],
    queryFn: () => api<TeamSummary[]>('/teams'),
    enabled: can('team.read'),
  });

  const pendingPasswords = (usersQuery.data ?? []).filter(
    (row) => row.mustChangePassword,
  ).length;

  return (
    <>
      <PageHeader
        title={`Hello, ${user?.name.split(' ')[0] ?? ''}`}
        subtitle={user ? `Signed in as ${ROLE_LABELS[user.role]}` : undefined}
      />

      <div className="space-y-4 px-4 pt-4 lg:px-6">
        {can('user.read') ? (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Stat
              label="Active people"
              value={usersQuery.data?.length}
              loading={usersQuery.isPending}
            />
            <Stat
              label="Teams"
              value={teamsQuery.data?.length}
              loading={teamsQuery.isPending}
            />
            <Stat
              label="Password pending"
              value={pendingPasswords}
              loading={usersQuery.isPending}
              tone={pendingPasswords > 0 ? 'warn' : undefined}
            />
            <Stat label="Your teams" value={user?.teams.length ?? 0} />
          </div>
        ) : null}

        {user && user.teams.length > 0 ? (
          <section className="card p-4">
            <h2 className="text-[11px] font-bold uppercase tracking-[0.6px] text-muted">
              You are in
            </h2>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {user.teams.map((team) => (
                <span
                  key={team.id}
                  className="rounded-full bg-accent-soft px-3 py-1.5 text-[11px] font-semibold text-accent-strong"
                >
                  {team.name}
                  {team.isLead ? ' · lead' : ''}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        <section className="card p-4">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.6px] text-muted">
            What is built so far
          </h2>
          <ul className="mt-3 space-y-2 text-[13px] font-medium">
            <li className="flex items-center gap-2.5">
              <Tick done />
              Sign-in, session handling and role-based access
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('user.read') ? (
                <Link to="/people" className="font-semibold text-accent">
                  People and logins
                </Link>
              ) : (
                'People and logins'
              )}
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('team.read') ? (
                <Link to="/teams" className="font-semibold text-accent">
                  Teams
                </Link>
              ) : (
                'Teams'
              )}
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('client.read') ? (
                <Link to="/clients" className="font-semibold text-accent">
                  Clients and contacts
                </Link>
              ) : (
                'Clients and contacts'
              )}
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('project.read.own') ? (
                <Link to="/projects" className="font-semibold text-accent">
                  Projects, milestones and tags
                </Link>
              ) : (
                'Projects, milestones and tags'
              )}
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('ticket.read') ? (
                <Link to="/tickets" className="font-semibold text-accent">
                  Tickets, including client requests
                </Link>
              ) : (
                'Tickets, including client requests'
              )}
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('budget.view') ? (
                <Link to="/budget" className="font-semibold text-accent">
                  Budget, costs and invoices
                </Link>
              ) : (
                'Budget, costs and invoices'
              )}
            </li>
            <li className="flex items-center gap-2.5 text-muted">
              <Tick /> Notes, links and files
            </li>
            <li className="flex items-center gap-2.5">
              <Tick done />
              {can('amc.read') ? (
                <Link to="/maintenance" className="font-semibold text-accent">
                  Maintenance contracts and checks
                </Link>
              ) : (
                'Maintenance contracts and checks'
              )}
            </li>
            <li className="flex items-center gap-2.5 text-muted">
              <Tick /> Dashboards, reports and the nightly sweep
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}

function Stat({
  label,
  value,
  loading,
  tone,
}: {
  label: string;
  value?: number;
  loading?: boolean;
  tone?: 'warn';
}) {
  return (
    <div className="card p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.6px] text-muted">
        {label}
      </p>
      <p
        className={`tnum mt-1.5 text-2xl font-bold -tracking-[0.8px] ${
          tone === 'warn' ? 'text-warn-ink' : ''
        }`}
      >
        {loading ? '—' : (value ?? 0)}
      </p>
    </div>
  );
}

function Tick({ done = false }: { done?: boolean }) {
  return (
    <span
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full ${
        done ? 'bg-ok-soft text-ok-ink' : 'border border-line text-line'
      }`}
      aria-hidden="true"
    >
      {done ? (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 13l4 4L19 7" />
        </svg>
      ) : null}
    </span>
  );
}
