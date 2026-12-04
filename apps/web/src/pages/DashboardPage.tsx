import type {
  DashboardCheckRow,
  DashboardContractRow,
  DashboardInvoiceRow,
  DashboardMilestoneRow,
  DashboardTaskRow,
  DashboardSummary,
  DashboardTicketRow,
} from '@pm-desk/types';
import { PROJECT_HEALTHS, ROLE_LABELS, formatMinor } from '@pm-desk/types';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { PageHeader } from '../components/AppShell';
import { HealthBadge, ProgressBar } from '../components/HealthBadge';
import { Spinner } from '../components/Spinner';
import { TicketAge } from '../components/TicketBadges';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDay } from '../lib/format';

/**
 * What needs attention, for whoever is looking.
 *
 * The server decides what goes on it: each section comes back `null` when the
 * person may not see it, so there is no capability logic here deciding what to
 * hide — which is the only way the two can't drift apart.
 *
 * Nothing on this page is a placeholder. An empty list says so in words,
 * because "nothing overdue" is worth reading and a chart of nothing is not.
 */
export function DashboardPage() {
  const { user } = useAuth();

  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<DashboardSummary>('/dashboard'),
  });

  const data = dashboard.data;

  return (
    <>
      <PageHeader
        title={`Hello, ${user?.name.split(' ')[0] ?? ''}`}
        subtitle={
          user
            ? `${ROLE_LABELS[user.role]} · ${
                data?.scope === 'own' ? 'your projects' : 'the whole portfolio'
              }`
            : undefined
        }
      />

      <div className="space-y-4 px-4 pt-4 lg:px-6">
        {dashboard.isPending ? (
          <div className="flex justify-center py-16 text-muted">
            <Spinner className="h-6 w-6" />
          </div>
        ) : null}

        {dashboard.isError ? (
          <section className="card p-4">
            <p className="text-sm font-medium text-muted">
              Could not load the dashboard just now. Everything else still works — try
              reloading.
            </p>
          </section>
        ) : null}

        {data ? (
          <>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <Stat
                label={data.scope === 'own' ? 'Your projects' : 'Active projects'}
                value={String(data.delivery.activeProjects)}
                to="/projects"
              />
              <Stat
                label="Milestones overdue"
                value={String(data.delivery.milestonesOverdue.length)}
                tone={data.delivery.milestonesOverdue.length > 0 ? 'bad' : undefined}
              />
              <Stat
                label="Open tickets"
                value={String(data.tickets.open)}
                hint={data.tickets.mine > 0 ? `${data.tickets.mine} yours` : undefined}
                to="/tickets"
              />
              {data.money ? (
                <Stat
                  label="Overdue to collect"
                  value={formatMinor(data.money.overdueMinor, data.money.currency)}
                  tone={data.money.overdueMinor > 0 ? 'bad' : undefined}
                  to="/budget"
                />
              ) : (
                <Stat
                  label="Tickets sitting longest"
                  value={String(data.tickets.byBucket.stale)}
                  tone={data.tickets.byBucket.stale > 0 ? 'warn' : undefined}
                />
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              <Panel
                title="Needs a look"
                hint="Worst first"
                action={{ to: '/projects', label: 'All projects' }}
                empty="Every project is on track."
                isEmpty={data.delivery.attention.length === 0}
              >
                <ul className="divide-y divide-hairline">
                  {data.delivery.attention.map((project) => (
                    <li key={project.id} className="px-4 py-3">
                      <Link to={`/projects/${project.id}`} className="block">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tnum text-[12px] font-bold text-muted">
                            {project.code}
                          </span>
                          <HealthBadge health={project.health} />
                          {project.slipDays > 0 ? (
                            <span className="tnum text-[12px] font-semibold text-bad-ink">
                              {project.slipDays}d slip
                            </span>
                          ) : null}
                          <span className="tnum ml-auto text-[12px] font-semibold text-muted">
                            {project.progress}%
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[13px] font-semibold">{project.name}</p>
                        <ProgressBar
                          value={project.progress}
                          health={project.health}
                          className="mt-2"
                        />
                        <p className="mt-1.5 text-[12px] font-medium text-muted">
                          Due {formatDay(project.plannedEndDate)}
                          {project.openTicketCount > 0
                            ? ` · ${project.openTicketCount} open ${
                                project.openTicketCount === 1 ? 'ticket' : 'tickets'
                              }`
                            : ''}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>

              {/* Before anything about the portfolio: what the reader
                  personally has to do. A member sees this and nothing about
                  money; an admin sees it above the rollups. */}
              <Panel
                title="Yours to do"
                hint={
                  data.tasks.open > data.tasks.mine.length
                    ? `${data.tasks.open} in all`
                    : undefined
                }
                empty="No tasks assigned to you."
                isEmpty={data.tasks.mine.length === 0}
              >
                <TaskList rows={data.tasks.mine} />
              </Panel>

              <Panel
                title="Milestones overdue"
                hint={
                  data.delivery.milestonesDueSoon.length > 0
                    ? `${data.delivery.milestonesDueSoon.length} more due within a week`
                    : undefined
                }
                empty="Nothing overdue."
                isEmpty={data.delivery.milestonesOverdue.length === 0}
              >
                <MilestoneList rows={data.delivery.milestonesOverdue} />
                {data.delivery.milestonesDueSoon.length > 0 ? (
                  <>
                    <p className="border-t border-line bg-canvas px-4 py-2 text-[12px] font-bold uppercase tracking-[0.5px] text-muted">
                      Due within a week
                    </p>
                    <MilestoneList rows={data.delivery.milestonesDueSoon} />
                  </>
                ) : null}
              </Panel>

              <Panel
                title="Tickets sitting longest"
                hint={`${data.tickets.byBucket.fresh} fresh · ${data.tickets.byBucket.aging} aging · ${data.tickets.byBucket.stale} over a week`}
                action={{ to: '/tickets', label: 'All tickets' }}
                empty="No open tickets."
                isEmpty={data.tickets.oldest.length === 0}
              >
                <ul className="divide-y divide-hairline">
                  {data.tickets.oldest.map((ticket) => (
                    <TicketRow key={ticket.id} ticket={ticket} />
                  ))}
                </ul>
              </Panel>

              {data.maintenance ? (
                <Panel
                  title="Maintenance"
                  action={{ to: '/maintenance', label: 'All maintenance' }}
                  empty="Nothing due in the next week, and no contract ending this month."
                  isEmpty={
                    data.maintenance.checksOverdue.length === 0 &&
                    data.maintenance.checksDueSoon.length === 0 &&
                    data.maintenance.contractsExpiring.length === 0
                  }
                >
                  <CheckList rows={data.maintenance.checksOverdue} heading="Overdue" />
                  <CheckList rows={data.maintenance.checksDueSoon} heading="Due within a week" />
                  <ContractList rows={data.maintenance.contractsExpiring} />
                </Panel>
              ) : null}

              {data.money ? (
                <Panel
                  title="Money"
                  action={{ to: '/budget', label: 'Budget' }}
                  isEmpty={false}
                >
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3">
                    <Figure
                      label="Raised, awaiting payment"
                      value={formatMinor(data.money.outstandingMinor, data.money.currency)}
                    />
                    <Figure
                      label="Of that, overdue"
                      value={formatMinor(data.money.overdueMinor, data.money.currency)}
                      tone={data.money.overdueMinor > 0 ? 'bad' : undefined}
                    />
                    <Figure
                      label="Received this month"
                      value={formatMinor(data.money.receivedThisMonthMinor, data.money.currency)}
                    />
                    <Figure
                      label="Still in draft, not sent"
                      value={formatMinor(data.money.draftedMinor, data.money.currency)}
                      tone={data.money.draftedMinor > 0 ? 'warn' : undefined}
                    />
                    {/* Only when there is some: a row of zero is noise on a
                        portfolio with no maintenance contracts. */}
                    {data.money.unbilledOverageMinor > 0 ? (
                      <Figure
                        label="Maintenance overage, unbilled"
                        value={formatMinor(
                          data.money.unbilledOverageMinor,
                          data.money.currency,
                        )}
                        tone="warn"
                      />
                    ) : null}
                  </div>

                  {data.money.overdueInvoices.length > 0 ? (
                    <>
                      <p className="border-t border-line bg-canvas px-4 py-2 text-[12px] font-bold uppercase tracking-[0.5px] text-muted">
                        Overdue invoices
                      </p>
                      <ul className="divide-y divide-hairline">
                        {data.money.overdueInvoices.map((invoice) => (
                          <InvoiceRow key={invoice.id} invoice={invoice} />
                        ))}
                      </ul>
                    </>
                  ) : null}
                </Panel>
              ) : null}

              <Panel title="Project health" hint="Across what you can see" isEmpty={false}>
                <ul className="divide-y divide-hairline">
                  {PROJECT_HEALTHS.filter((health) => data.delivery.byHealth[health] > 0).map(
                    (health) => (
                      <li
                        key={health}
                        className="flex items-center gap-3 px-4 py-2.5 text-[13px] font-medium"
                      >
                        <HealthBadge health={health} />
                        <span className="tnum ml-auto font-bold">
                          {data.delivery.byHealth[health]}
                        </span>
                      </li>
                    ),
                  )}
                  {PROJECT_HEALTHS.every((health) => data.delivery.byHealth[health] === 0) ? (
                    <li className="px-4 py-6 text-center text-sm font-medium text-muted">
                      No projects yet.
                    </li>
                  ) : null}
                </ul>
              </Panel>
            </div>

            <p className="pb-2 text-center text-[12px] font-medium text-muted">
              Worked out when this page loaded. Notices about overdue work are raised
              overnight and turn up on the bell.
            </p>
          </>
        ) : null}
      </div>
    </>
  );
}

// --- the pieces -----------------------------------------------------------

/**
 * The reader's own open tasks, soonest first.
 *
 * Each row says which milestone and project it belongs to, because a task
 * title on its own does not place the work.
 */
function TaskList({ rows }: { rows: DashboardTaskRow[] }) {
  if (rows.length === 0) return null;

  return (
    <ul className="divide-y divide-hairline">
      {rows.map((task) => (
        <li key={task.id} className="px-4 py-2.5">
          <Link to={`/projects/${task.project.id}`} className="block">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 text-[13px] font-semibold">{task.title}</span>
              {task.dueDate ? (
                <span
                  className={`tnum shrink-0 text-[12px] font-bold ${
                    task.daysOverdue > 0 ? 'text-bad-ink' : 'text-muted'
                  }`}
                >
                  {task.daysOverdue > 0
                    ? `${task.daysOverdue}d late`
                    : formatDay(task.dueDate)}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-[12px] font-medium text-muted">
              {task.project.code} · {task.milestone.title}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function MilestoneList({ rows }: { rows: DashboardMilestoneRow[] }) {
  if (rows.length === 0) return null;

  return (
    <ul className="divide-y divide-hairline">
      {rows.map((milestone) => (
        <li key={milestone.id} className="px-4 py-2.5">
          <Link to={`/projects/${milestone.project.id}`} className="block">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                {milestone.title}
              </span>
              <span
                className={`tnum shrink-0 text-[12px] font-bold ${
                  milestone.daysOverdue > 0 ? 'text-bad-ink' : 'text-muted'
                }`}
              >
                {milestone.daysOverdue > 0
                  ? `${milestone.daysOverdue}d late`
                  : formatDay(milestone.dueDate)}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] font-medium text-muted">
              {milestone.project.code}
              {milestone.owner ? ` · ${milestone.owner.name}` : ' · nobody assigned'}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TicketRow({ ticket }: { ticket: DashboardTicketRow }) {
  return (
    <li className="px-4 py-2.5">
      <Link to={`/tickets/${ticket.id}`} className="block">
        <div className="flex items-start gap-2">
          <span className="tnum shrink-0 text-[12px] font-bold text-muted">{ticket.number}</span>
          <span className="ml-auto shrink-0">
            <TicketAge days={ticket.ageDays} bucket={ticket.ageBucket} />
          </span>
        </div>
        <p className="mt-0.5 truncate text-[13px] font-semibold">{ticket.title}</p>
        <p className="mt-0.5 text-[12px] font-medium text-muted">
          {ticket.assignee ? ticket.assignee.name : 'Nobody assigned'}
        </p>
      </Link>
    </li>
  );
}

function CheckList({ rows, heading }: { rows: DashboardCheckRow[]; heading: string }) {
  if (rows.length === 0) return null;

  return (
    <>
      <p className="border-t border-line bg-canvas px-4 py-2 text-[12px] font-bold uppercase tracking-[0.5px] text-muted">
        {heading}
      </p>
      <ul className="divide-y divide-hairline">
        {rows.map((check) => (
          <li key={check.id} className="flex items-center gap-2 px-4 py-2.5">
            <Link to="/maintenance" className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{check.label}</p>
              <p className="mt-0.5 text-[12px] font-medium text-muted">{check.project.code}</p>
            </Link>
            <span
              className={`tnum shrink-0 text-[12px] font-bold ${
                check.isOverdue ? 'text-bad-ink' : 'text-muted'
              }`}
            >
              {check.isOverdue ? `${check.daysOverdue}d late` : formatDay(check.dueAt)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function ContractList({ rows }: { rows: DashboardContractRow[] }) {
  if (rows.length === 0) return null;

  return (
    <>
      <p className="border-t border-line bg-canvas px-4 py-2 text-[12px] font-bold uppercase tracking-[0.5px] text-muted">
        Contracts ending
      </p>
      <ul className="divide-y divide-hairline">
        {rows.map((contract) => (
          <li key={contract.id} className="flex items-center gap-2 px-4 py-2.5">
            <Link to="/maintenance" className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{contract.label}</p>
              <p className="mt-0.5 text-[12px] font-medium text-muted">
                {contract.project.code} · ends {formatDay(contract.periodEnd)}
              </p>
            </Link>
            {/* A renewal already in place is the answer to "ending soon", so
                say so rather than leaving it looking like a job to do. */}
            {contract.hasSuccessor ? (
              <span className="chip bg-ok-soft text-ok-ink">Renewed</span>
            ) : (
              <span className="tnum shrink-0 text-[12px] font-bold text-warn-ink">
                {contract.daysLeft}d left
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function InvoiceRow({ invoice }: { invoice: DashboardInvoiceRow }) {
  return (
    <li className="px-4 py-2.5">
      <Link to="/budget" className="block">
        <div className="flex items-start gap-2">
          <span className="tnum shrink-0 text-[12px] font-bold text-muted">{invoice.number}</span>
          <span className="tnum ml-auto shrink-0 text-[13px] font-bold">
            {formatMinor(invoice.totalMinor, invoice.currency)}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[12px] font-medium text-muted">
          {invoice.client} · {invoice.project.code} ·{' '}
          <span className="font-bold text-bad-ink">{invoice.daysOverdue}d overdue</span>
        </p>
      </Link>
    </li>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
  to,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'bad' | 'warn';
  to?: string;
}) {
  const body = (
    <>
      <p className="text-[12px] font-semibold uppercase tracking-[0.6px] text-muted">{label}</p>
      <p
        className={`tnum mt-1.5 text-2xl font-bold -tracking-[0.8px] ${
          tone === 'bad' ? 'text-bad-ink' : tone === 'warn' ? 'text-warn-ink' : ''
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 h-4 text-[12px] font-medium text-muted">{hint ?? ''}</p>
    </>
  );

  return to ? (
    <Link to={to} className="card p-4 transition-colors hover:border-accent">
      {body}
    </Link>
  ) : (
    <div className="card p-4">{body}</div>
  );
}

function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'bad' | 'warn';
}) {
  return (
    <div>
      <p className="text-[12px] font-semibold uppercase tracking-[0.5px] text-muted">{label}</p>
      <p
        className={`tnum mt-1 text-[15px] font-bold ${
          tone === 'bad' ? 'text-bad-ink' : tone === 'warn' ? 'text-warn-ink' : ''
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function Panel({
  title,
  hint,
  action,
  children,
  empty,
  isEmpty,
}: {
  title: string;
  hint?: string;
  action?: { to: string; label: string };
  children: ReactNode;
  empty?: string;
  isEmpty: boolean;
}) {
  // A <section> is only announced as a landmark once it has a name, so each
  // panel points at its own heading. Without this a screen reader walks the
  // dashboard as one undifferentiated run of text.
  const headingId = `panel-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <section className="card" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <h2
          id={headingId}
          className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted"
        >
          {title}
        </h2>
        {hint ? <span className="text-[12px] font-medium text-muted">{hint}</span> : null}
        {action ? (
          <Link
            to={action.to}
            className="ml-auto text-[12px] font-semibold text-accent hover:underline"
          >
            {action.label}
          </Link>
        ) : null}
      </div>

      {isEmpty ? (
        <p className="px-4 py-8 text-center text-sm font-medium text-muted">
          {empty ?? 'Nothing here.'}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

