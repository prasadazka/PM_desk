import type {
  Priority,
  ProjectSummary,
  TicketCategory,
  TicketStatus,
  TicketSummary,
  UserSummary,
} from '@pm-desk/types';
import {
  CLOSED_TICKET_STATUSES,
  PRIORITIES,
  TICKET_CATEGORIES,
  TICKET_CATEGORY_LABELS,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  formatMinutes,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { Alert } from '../components/Alert';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { ChannelChip } from '../components/TicketBadges';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';

/**
 * Raises an internal ticket when given no `ticket`, and edits one when given
 * it. A client request is logged through LogRequestSheet instead — that flow
 * needs the verbatim message and a backdated time, which this does not ask for.
 */
export function TicketSheet({
  open,
  ticket,
  onClose,
}: {
  open: boolean;
  ticket?: TicketSummary | null;
  onClose: () => void;
}) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const isEdit = Boolean(ticket);

  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TicketCategory>('BUG');
  const [priority, setPriority] = useState<Priority>('P3');
  const [status, setStatus] = useState<TicketStatus>('NEW');
  const [assigneeId, setAssigneeId] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [billable, setBillable] = useState(false);
  const [minutes, setMinutes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const projects = useQuery({
    queryKey: ['projects', 'bucket=open'],
    queryFn: () => api<ProjectSummary[]>('/projects?bucket=open'),
    enabled: open && !isEdit,
  });
  const people = useQuery({
    queryKey: ['users', 'active'],
    queryFn: () => api<UserSummary[]>('/users?status=active'),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    setProjectId('');
    setTitle(ticket?.title ?? '');
    setDescription(ticket?.description ?? '');
    setCategory(ticket?.category ?? 'BUG');
    setPriority(ticket?.priority ?? 'P3');
    setStatus(ticket?.status ?? 'NEW');
    setAssigneeId(ticket?.assignee?.id ?? '');
    setResolutionNotes(ticket?.resolutionNotes ?? '');
    setBillable(ticket?.billable ?? false);
    setMinutes(ticket && ticket.minutesSpent > 0 ? String(ticket.minutesSpent) : '');
  }, [open, ticket]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        description: description.trim() || undefined,
        category,
        priority,
        assigneeId: assigneeId || null,
        billable,
        minutesSpent: minutes.trim() === '' ? 0 : Number(minutes),
      };
      return isEdit
        ? api<TicketSummary>(`/tickets/${ticket!.id}`, {
            method: 'PATCH',
            body: { ...body, status, resolutionNotes: resolutionNotes.trim() || undefined },
          })
        : api<TicketSummary>('/tickets', {
            method: 'POST',
            body: { ...body, projectId, source: 'TEAM', intakeChannel: 'APP' },
          });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tickets'] });
      void queryClient.invalidateQueries({ queryKey: ['ticket-counts'] });
      onClose();
    },
    onError: (cause) => setError(describe(cause)),
  });

  const missing = [
    !isEdit && !projectId && 'a project',
    !title.trim() && 'a summary',
  ].filter((item): item is string => Boolean(item));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isEdit ? (ticket?.number ?? 'Ticket') : 'Raise a ticket'}
      description={isEdit ? ticket?.project.name : 'Something your team found, on a project you are on.'}
      footer={
        <div>
          {missing.length > 0 ? (
            <p className="mb-2 text-[12px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <button
            type="submit"
            form="ticket-form"
            disabled={save.isPending || missing.length > 0}
            className="btn-primary w-full"
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? 'Saving' : isEdit ? 'Save changes' : 'Raise ticket'}
          </button>
        </div>
      }
    >
      <form
        id="ticket-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setError(null);
          save.mutate();
        }}
        className="space-y-4"
        noValidate
      >
        {error ? <Alert tone="error">{error}</Alert> : null}

        {/* What the client actually said, shown read-only and never edited. */}
        {ticket?.originalMessage ? (
          <section className="rounded-field bg-canvas p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <ChannelChip channel={ticket.intakeChannel} source={ticket.source} />
              <span className="text-[12px] font-medium text-muted">
                {ticket.reportedByContact?.name ?? 'Client'} ·{' '}
                {formatDateTime(ticket.reportedAt)}
              </span>
            </div>
            <blockquote className="mt-2.5 whitespace-pre-wrap border-l-2 border-line pl-3 text-[13px] leading-relaxed text-ink">
              {ticket.originalMessage}
            </blockquote>
            <p className="mt-2 text-[12px] font-medium text-muted">
              Their words, kept as sent. Logged by {ticket.raisedBy.name}.
            </p>
          </section>
        ) : null}

        {!isEdit ? (
          <div>
            <label htmlFor="tk-project" className="label label-required">
              Project
            </label>
            <select
              id="tk-project"
              required
              value={projectId}
              onChange={(event) => {
                setProjectId(event.target.value);
                setError(null);
              }}
              className="input mt-1.5"
            >
              <option value="">Choose a project…</option>
              {(projects.data ?? []).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.code} · {option.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div>
          <label htmlFor="tk-title" className="label label-required">
            Summary
          </label>
          <input
            id="tk-title"
            required
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setError(null);
            }}
            className="input mt-1.5"
            placeholder="Product filter resets on back navigation"
          />
        </div>

        <div>
          <label htmlFor="tk-description" className="label">
            Detail
          </label>
          <textarea
            id="tk-description"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5"
            placeholder="Steps to reproduce, which browser, anything that narrows it down."
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tk-category" className="label">
              Type
            </label>
            <select
              id="tk-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as TicketCategory)}
              className="input mt-1.5"
            >
              {TICKET_CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {TICKET_CATEGORY_LABELS[option]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tk-priority" className="label">
              Priority
            </label>
            <select
              id="tk-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as Priority)}
              className="input mt-1.5"
            >
              {PRIORITIES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tk-assignee" className="label">
              Assigned to
            </label>
            <select
              id="tk-assignee"
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
              className="input mt-1.5"
            >
              <option value="">Nobody yet</option>
              {(people.data ?? []).map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>

          {isEdit ? (
            <div>
              <label htmlFor="tk-status" className="label">
                Status
              </label>
              <select
                id="tk-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as TicketStatus)}
                className="input mt-1.5"
              >
                {/* Resolving is gated server-side, so the options a member
                    cannot use are not offered either. */}
                {TICKET_STATUSES.filter(
                  (option) => can('ticket.close') || !CLOSED_TICKET_STATUSES.includes(option),
                ).map((option) => (
                  <option key={option} value={option}>
                    {TICKET_STATUS_LABELS[option]}
                  </option>
                ))}
              </select>
              {!can('ticket.close') ? (
                <p className="mt-1.5 text-[12px] font-medium text-muted">
                  Resolving or closing is a manager&rsquo;s call.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="card space-y-3 p-3">
          <div className="flex items-center gap-3">
            <label htmlFor="tk-billable" className="flex-1 text-[13px] font-medium">
              Billable work
            </label>
            <input
              id="tk-billable"
              type="checkbox"
              checked={billable}
              onChange={(event) => setBillable(event.target.checked)}
              className="h-5 w-5 shrink-0 accent-accent"
            />
          </div>
          <div>
            <label htmlFor="tk-minutes" className="label">
              Time spent (minutes)
            </label>
            <input
              id="tk-minutes"
              type="number"
              min={0}
              step={5}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              className="input mt-1.5 tnum sm:w-40"
              placeholder="0"
            />
            {minutes && Number(minutes) > 0 ? (
              <p className="mt-1.5 text-[12px] font-medium text-muted">
                {formatMinutes(Number(minutes))}
              </p>
            ) : null}
          </div>
        </div>

        {isEdit ? (
          <div>
            <label htmlFor="tk-resolution" className="label">
              Resolution notes
            </label>
            <textarea
              id="tk-resolution"
              rows={2}
              value={resolutionNotes}
              onChange={(event) => setResolutionNotes(event.target.value)}
              className="input mt-1.5 h-auto resize-none py-2.5"
              placeholder="What was done, and anything the client was told."
            />
            {ticket?.source === 'CLIENT' ? (
              <p className="mt-1.5 text-[12px] font-medium text-muted">
                Required before a client request can be resolved or closed.
              </p>
            ) : null}
            {ticket && ticket.reopenCount > 0 ? (
              <p className="mt-1.5 text-[12px] font-medium text-warn-ink">
                Reopened {ticket.reopenCount} time{ticket.reopenCount === 1 ? '' : 's'}.
              </p>
            ) : null}
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
