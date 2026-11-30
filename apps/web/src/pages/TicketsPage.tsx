import type { TicketCounts, TicketSummary } from '@pm-desk/types';
import { AGE_BUCKETS, TICKET_CATEGORY_LABELS, formatMinutes } from '@pm-desk/types';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { PriorityBadge } from '../components/HealthBadge';
import { Spinner } from '../components/Spinner';
import { ChannelChip, TicketAge, TicketStatusBadge } from '../components/TicketBadges';
import { PlusIcon, SearchIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { LogRequestSheet } from './LogRequestSheet';
import { TicketSheet } from './TicketSheet';

type Bucket = 'open' | 'closed' | 'all';

export function TicketsPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [logging, setLogging] = useState(false);
  const [raising, setRaising] = useState(false);
  const { id: routeTicketId } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const bucket = (params.get('bucket') as Bucket | null) ?? 'open';
  const source = params.get('source') ?? '';
  const mine = params.get('mine') === 'true';
  const unassigned = params.get('unassigned') === 'true';

  const query = new URLSearchParams();
  query.set('bucket', bucket);
  if (source) query.set('source', source);
  if (mine) query.set('mine', 'true');
  if (unassigned) query.set('unassigned', 'true');

  const ticketsQuery = useQuery({
    queryKey: ['tickets', query.toString()],
    queryFn: () => api<TicketSummary[]>(`/tickets?${query.toString()}`),
  });

  /**
   * The open ticket comes from the address, so a ticket can be linked to and
   * a reload keeps it open. Fetched separately: it may not be in the current
   * filter, or even on the first page.
   */
  const openTicket = useQuery({
    queryKey: ['ticket', routeTicketId],
    queryFn: () => api<TicketSummary>(`/tickets/${routeTicketId}`),
    enabled: Boolean(routeTicketId),
  });

  const countsQuery = useQuery({
    queryKey: ['ticket-counts'],
    queryFn: () => api<TicketCounts>('/tickets/counts'),
  });

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const needle = search.trim().toLowerCase();
  const visible = (ticketsQuery.data ?? []).filter((ticket) =>
    !needle
      ? true
      : [ticket.number, ticket.title, ticket.project.name, ticket.client.name]
          .join(' ')
          .toLowerCase()
          .includes(needle),
  );

  const counts = countsQuery.data;

  return (
    <>
      <PageHeader
        title="Tickets"
        subtitle={
          counts
            ? `${counts.open} open · ${counts.fromClient} from clients · ${counts.unassigned} unassigned`
            : undefined
        }
        action={
          can('ticket.log_for_client') ? (
            <button
              type="button"
              onClick={() => setLogging(true)}
              className="btn-primary hidden lg:inline-flex"
            >
              <PlusIcon size={18} />
              Log client request
            </button>
          ) : undefined
        }
      />

      <div className="px-4 pt-4 lg:px-6">
        {/* Age buckets, not an SLA clock — see the note in types/tickets.ts. */}
        {counts ? (
          <div className="grid grid-cols-3 gap-2.5">
            {AGE_BUCKETS.map((bucketDef, index) => (
              <AgeTile
                key={bucketDef.key}
                label={bucketDef.label}
                value={counts[bucketDef.key]}
                tone={index === 1 ? 'warn' : index === 2 ? 'bad' : undefined}
              />
            ))}
          </div>
        ) : null}

        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={17} />
            </span>
            <label htmlFor="ticket-search" className="sr-only">
              Search tickets
            </label>
            <input
              id="ticket-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by number, title, project or client"
              className="input pl-10"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter tickets">
            {(['open', 'closed', 'all'] as Bucket[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setParam('bucket', option === 'open' ? null : option)}
                aria-pressed={bucket === option}
                className={`h-tap rounded-field px-3.5 text-xs font-semibold capitalize ${
                  bucket === option
                    ? 'bg-ink text-white'
                    : 'border border-line bg-surface text-muted'
                }`}
              >
                {option}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setParam('source', source === 'CLIENT' ? null : 'CLIENT')}
              aria-pressed={source === 'CLIENT'}
              className={`h-tap rounded-field px-3.5 text-xs font-semibold ${
                source === 'CLIENT'
                  ? 'bg-ink text-white'
                  : 'border border-line bg-surface text-muted'
              }`}
            >
              Client
            </button>
            <button
              type="button"
              onClick={() => setParam('mine', mine ? null : 'true')}
              aria-pressed={mine}
              className={`h-tap rounded-field px-3.5 text-xs font-semibold ${
                mine ? 'bg-ink text-white' : 'border border-line bg-surface text-muted'
              }`}
            >
              Mine
            </button>
            <button
              type="button"
              onClick={() => setParam('unassigned', unassigned ? null : 'true')}
              aria-pressed={unassigned}
              className={`h-tap rounded-field px-3.5 text-xs font-semibold ${
                unassigned ? 'bg-ink text-white' : 'border border-line bg-surface text-muted'
              }`}
            >
              Unassigned
            </button>
          </div>
        </div>

        {ticketsQuery.isPending ? (
          <div className="flex justify-center py-12 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}
        {routeTicketId && openTicket.isError ? (
          <div className="mt-3">
            <Alert tone="error">That ticket does not exist, or is not on a project you can see.</Alert>
          </div>
        ) : null}
        {ticketsQuery.isError ? (
          <div className="mt-3">
            <Alert tone="error">{describe(ticketsQuery.error)}</Alert>
          </div>
        ) : null}
        {ticketsQuery.isSuccess && visible.length === 0 ? (
          <p className="py-10 text-center text-sm font-medium text-muted">
            {needle ? 'Nothing matches that.' : 'No tickets here.'}
          </p>
        ) : null}

        <div className="mt-3 space-y-2.5 pb-6">
          {visible.map((ticket) => (
            <article key={ticket.id} className="card p-3.5">
              <Link to={`/tickets/${ticket.id}`} className="block text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <PriorityBadge priority={ticket.priority} />
                  <ChannelChip channel={ticket.intakeChannel} source={ticket.source} />
                  <TicketStatusBadge status={ticket.status} />
                  <span className="ml-auto">
                    <TicketAge days={ticket.ageDays} bucket={ticket.ageBucket} />
                  </span>
                </div>

                <h2 className="mt-2 text-[14px] font-semibold leading-snug -tracking-[0.1px]">
                  {ticket.title}
                </h2>

                <p className="mt-1.5 text-[11px] font-medium text-muted">
                  <span className="tnum">{ticket.number}</span> · {ticket.client.name} ·{' '}
                  {TICKET_CATEGORY_LABELS[ticket.category]} ·{' '}
                  {ticket.assignee ? ticket.assignee.name : 'Unassigned'}
                  {ticket.billable && ticket.minutesSpent > 0
                    ? ` · billable ${formatMinutes(ticket.minutesSpent)}`
                    : ''}
                </p>

                {ticket.source === 'CLIENT' ? (
                  <p className="mt-1 text-[11px] font-medium text-muted">
                    Reported {formatDateTime(ticket.reportedAt)}
                    {ticket.reportedByContact ? ` by ${ticket.reportedByContact.name}` : ''}
                  </p>
                ) : null}
              </Link>
            </article>
          ))}
        </div>
      </div>

      {/* The manager's most frequent phone action, so it gets the floating button. */}
      {can('ticket.log_for_client') ? (
        <button
          type="button"
          onClick={() => setLogging(true)}
          aria-label="Log a client request"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      {can('ticket.create') ? (
        <div className="px-4 pb-8 lg:px-6">
          <button
            type="button"
            onClick={() => setRaising(true)}
            className="btn-secondary w-full sm:w-auto"
          >
            Raise an internal ticket
          </button>
        </div>
      ) : null}

      <LogRequestSheet open={logging} onClose={() => setLogging(false)} />
      <TicketSheet open={raising} onClose={() => setRaising(false)} />
      <TicketSheet
        open={Boolean(routeTicketId) && openTicket.isSuccess}
        ticket={openTicket.data}
        onClose={() => navigate('/tickets', { replace: true })}
      />
    </>
  );
}

function AgeTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: 'warn' | 'bad';
}) {
  const tones = {
    warn: 'bg-warn-soft text-warn-ink',
    bad: 'bg-bad-soft text-bad-ink',
  };
  return (
    <div className={`rounded-field p-3 ${tone ? tones[tone] : 'card'}`}>
      <p className="tnum text-xl font-bold -tracking-[0.5px]">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-[0.4px]">{label}</p>
    </div>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
