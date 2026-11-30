import type {
  ClientSummary,
  IntakeChannel,
  Priority,
  ProjectSummary,
  TicketCategory,
  TicketSummary,
} from '@pm-desk/types';
import {
  INTAKE_CHANNELS,
  INTAKE_CHANNEL_LABELS,
  PRIORITIES,
  TICKET_CATEGORIES,
  TICKET_CATEGORY_LABELS,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { Alert } from '../components/Alert';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { ApiError, api } from '../lib/api';

/** `<input type="datetime-local">` wants `YYYY-MM-DDTHH:mm` in local time. */
function nowForInput(): string {
  const now = new Date();
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
}

/**
 * Logging a request a client made somewhere else.
 *
 * Clients have no login, so this is how their words get into the system. Two
 * things make it its own form rather than a mode of the ticket form: the
 * message is pasted verbatim, and the time it was reported is almost never
 * now — it gets backdated to when the message actually arrived.
 */
export function LogRequestSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();

  const [projectId, setProjectId] = useState('');
  const [contactId, setContactId] = useState('');
  const [channel, setChannel] = useState<IntakeChannel>('WHATSAPP');
  const [reportedAt, setReportedAt] = useState(nowForInput());
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TicketCategory>('CHANGE_REQUEST');
  const [priority, setPriority] = useState<Priority>('P2');
  const [billable, setBillable] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const projects = useQuery({
    queryKey: ['projects', 'bucket=open'],
    queryFn: () => api<ProjectSummary[]>('/projects?bucket=open'),
    enabled: open,
  });
  const clients = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientSummary[]>('/clients?status=all'),
    enabled: open,
  });

  const project = (projects.data ?? []).find((p) => p.id === projectId);
  const contacts = useMemo(
    () => (clients.data ?? []).find((c) => c.id === project?.client.id)?.contacts ?? [],
    [clients.data, project],
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setProjectId('');
    setContactId('');
    setChannel('WHATSAPP');
    setReportedAt(nowForInput());
    setMessage('');
    setTitle('');
    setCategory('CHANGE_REQUEST');
    setPriority('P2');
    setBillable(true);
  }, [open]);

  // Default to the client's primary contact, which is right most of the time.
  useEffect(() => {
    if (contacts.length === 0) {
      setContactId('');
      return;
    }
    const primary = contacts.find((c) => c.isPrimary) ?? contacts[0];
    setContactId((current) =>
      contacts.some((c) => c.id === current) ? current : (primary?.id ?? ''),
    );
  }, [contacts]);

  const save = useMutation({
    mutationFn: () =>
      api<TicketSummary>('/tickets', {
        method: 'POST',
        body: {
          projectId,
          title: title.trim(),
          // Sent exactly as pasted. Trimming here would quietly undo the
          // verbatim storage the API goes out of its way to preserve.
          originalMessage: message.trim() ? message : undefined,
          source: 'CLIENT',
          category,
          priority,
          intakeChannel: channel,
          reportedByContactId: contactId,
          reportedAt: new Date(reportedAt).toISOString(),
          billable,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tickets'] });
      void queryClient.invalidateQueries({ queryKey: ['ticket-counts'] });
      onClose();
    },
    onError: (cause) => setError(describe(cause)),
  });

  const missing = [
    !projectId && 'a project',
    !contactId && 'who asked',
    !title.trim() && 'a summary',
  ].filter((item): item is string => Boolean(item));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Log client request"
      description="For something a client asked for on WhatsApp, a call or in a meeting."
      footer={
        <div>
          {missing.length > 0 ? (
            <p className="mb-2 text-[11px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <button
            type="submit"
            form="log-request"
            disabled={save.isPending || missing.length > 0}
            className="btn-primary w-full"
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? 'Logging' : 'Create ticket'}
          </button>
        </div>
      }
    >
      <form
        id="log-request"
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

        <div>
          <label htmlFor="lr-project" className="label label-required">
            Project
          </label>
          <select
            id="lr-project"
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
                {option.code} · {option.client.name} · {option.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="lr-contact" className="label label-required">
              Reported by
            </label>
            <select
              id="lr-contact"
              required
              value={contactId}
              onChange={(event) => setContactId(event.target.value)}
              className="input mt-1.5"
              disabled={!projectId}
            >
              {contacts.length === 0 ? (
                <option value="">
                  {projectId ? 'That client has no contacts yet' : 'Choose a project first'}
                </option>
              ) : null}
              {contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name}
                  {contact.isPrimary ? ' (primary)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lr-when" className="label">
              Reported on
            </label>
            <input
              id="lr-when"
              type="datetime-local"
              value={reportedAt}
              onChange={(event) => setReportedAt(event.target.value)}
              className="input mt-1.5"
              aria-describedby="lr-when-hint"
            />
            <p id="lr-when-hint" className="mt-1.5 text-[11px] font-medium text-muted">
              When they actually asked, not when you are typing this in.
            </p>
          </div>
        </div>

        <fieldset>
          <legend className="label">Came in via</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {INTAKE_CHANNELS.filter((option) => option !== 'APP').map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setChannel(option)}
                aria-pressed={channel === option}
                className={`h-10 rounded-field px-3.5 text-xs font-semibold ${
                  channel === option
                    ? 'bg-accent text-white'
                    : 'border border-field bg-surface text-muted'
                }`}
              >
                {INTAKE_CHANNEL_LABELS[option]}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="lr-message" className="label">
            Paste their message
          </label>
          <textarea
            id="lr-message"
            rows={4}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5 leading-relaxed"
            placeholder="Hi, we need two more room categories on the booking page before the season starts…"
            aria-describedby="lr-message-hint"
          />
          <p id="lr-message-hint" className="mt-1.5 text-[11px] font-medium text-muted">
            Kept word for word on the ticket, so there is no argument later about
            what was asked for.
          </p>
        </div>

        <div>
          <label htmlFor="lr-title" className="label label-required">
            Summary
          </label>
          <input
            id="lr-title"
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="input mt-1.5"
            placeholder="Add two room categories, remove offer banner"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="lr-category" className="label">
              Type
            </label>
            <select
              id="lr-category"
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
            <label htmlFor="lr-priority" className="label">
              Priority
            </label>
            <select
              id="lr-priority"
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

        <div className="card flex items-center gap-3 p-3">
          <label htmlFor="lr-billable" className="flex-1 text-[13px] font-medium">
            Billable work
            <span className="mt-0.5 block text-[11px] font-medium text-muted">
              Counts against their maintenance hours once that module lands.
            </span>
          </label>
          <input
            id="lr-billable"
            type="checkbox"
            checked={billable}
            onChange={(event) => setBillable(event.target.checked)}
            className="h-5 w-5 shrink-0 accent-accent"
          />
        </div>
      </form>
    </Sheet>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
