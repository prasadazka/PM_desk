import type { ClientContactSummary, ClientSummary } from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { PlusIcon, SearchIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';

type BlankContact = Omit<ClientContactSummary, 'id'> & { id?: string };

const emptyContact = (): BlankContact => ({
  name: '',
  email: null,
  phone: null,
  designation: null,
  isPrimary: false,
});

export function ClientsPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<ClientSummary | 'new' | null>(null);
  const [archiving, setArchiving] = useState<ClientSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientSummary[]>('/clients?status=all'),
  });

  const archive = useMutation({
    mutationFn: (id: string) => api<void>(`/clients/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setArchiving(null);
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
    },
    onError: (cause) => {
      setArchiving(null);
      setError(describe(cause));
    },
  });

  const needle = search.trim().toLowerCase();
  const visible = (clientsQuery.data ?? []).filter((client) =>
    !needle
      ? true
      : [client.name, client.industry ?? '', ...client.contacts.map((c) => c.name)]
          .join(' ')
          .toLowerCase()
          .includes(needle),
  );

  return (
    <>
      <PageHeader
        title="Clients"
        subtitle="Who the work is for. Clients have no login — this is reference only."
        action={
          can('client.manage') ? (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="btn-primary hidden lg:inline-flex"
            >
              <PlusIcon size={18} />
              New client
            </button>
          ) : undefined
        }
      />

      <div className="px-4 pt-4 lg:px-6">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon size={17} />
          </span>
          <label htmlFor="client-search" className="sr-only">
            Search clients
          </label>
          <input
            id="client-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by client, industry or contact"
            className="input pl-10"
          />
        </div>

        {error ? (
          <div className="mt-3">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}

        {clientsQuery.isPending ? (
          <div className="flex justify-center py-12 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}
        {clientsQuery.isError ? <Alert tone="error">{describe(clientsQuery.error)}</Alert> : null}
        {clientsQuery.isSuccess && visible.length === 0 ? (
          <p className="py-10 text-center text-sm font-medium text-muted">
            {needle ? 'No clients match that.' : 'No clients yet.'}
          </p>
        ) : null}

        <div className="mt-4 grid gap-2.5 pb-6 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((client) => {
            const primary = client.contacts.find((c) => c.isPrimary) ?? client.contacts[0];
            return (
              <article key={client.id} className="card flex flex-col p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-semibold -tracking-[0.2px]">{client.name}</h2>
                  {!client.isActive ? (
                    <span className="chip bg-hold-soft text-hold-ink">Inactive</span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs font-medium text-muted">
                  {client.industry ?? 'No industry set'}
                </p>

                <dl className="mt-3 flex gap-5">
                  <div>
                    <dt className="text-[12px] font-semibold uppercase tracking-[0.5px] text-muted">
                      Projects
                    </dt>
                    <dd className="tnum text-lg font-bold -tracking-[0.4px]">
                      {client.projectCount}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] font-semibold uppercase tracking-[0.5px] text-muted">
                      Open
                    </dt>
                    <dd className="tnum text-lg font-bold -tracking-[0.4px]">
                      {client.activeProjectCount}
                    </dd>
                  </div>
                </dl>

                {primary ? (
                  <p className="mt-3 text-xs font-medium text-muted">
                    <span className="font-semibold text-ink">{primary.name}</span>
                    {primary.designation ? ` · ${primary.designation}` : ''}
                    {primary.phone ? ` · ${primary.phone}` : ''}
                  </p>
                ) : (
                  <p className="mt-3 text-xs font-medium text-muted">No contacts yet</p>
                )}

                <div className="mt-3 flex flex-wrap gap-2 border-t border-hairline pt-3">
                  <Link
                    to={`/projects?clientId=${client.id}`}
                    className="btn-secondary h-10 px-3 text-xs"
                  >
                    Projects
                  </Link>
                  {can('client.manage') ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditing(client)}
                        className="btn-secondary h-10 px-3 text-xs"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setArchiving(client)}
                        className="btn-danger h-10 px-3 text-xs"
                      >
                        Archive
                      </button>
                    </>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {can('client.manage') ? (
        <button
          type="button"
          onClick={() => setEditing('new')}
          aria-label="Add a client"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      <ConfirmDialog
        open={archiving !== null}
        title={`Archive ${archiving?.name ?? 'this client'}?`}
        description="They disappear from the list and from project pickers. A client with projects still on the books cannot be archived."
        confirmLabel="Archive"
        busy={archive.isPending}
        onConfirm={() => archiving && archive.mutate(archiving.id)}
        onCancel={() => setArchiving(null)}
      />

      <ClientSheet
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void queryClient.invalidateQueries({ queryKey: ['clients'] });
        }}
      />
    </>
  );
}

function ClientSheet({
  target,
  onClose,
  onSaved,
}: {
  target: ClientSummary | 'new' | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = target === 'new';
  const client = target && target !== 'new' ? target : null;

  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [website, setWebsite] = useState('');
  const [notes, setNotes] = useState('');
  const [contacts, setContacts] = useState<BlankContact[]>([emptyContact()]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setError(null);
    setName(client?.name ?? '');
    setIndustry(client?.industry ?? '');
    setWebsite(client?.website ?? '');
    setNotes(client?.notes ?? '');
    setContacts(client?.contacts.length ? client.contacts : [emptyContact()]);
  }, [target, client]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        industry: industry.trim() || undefined,
        website: website.trim() || undefined,
        notes: notes.trim() || undefined,
        contacts: contacts
          .filter((contact) => contact.name.trim())
          .map((contact) => ({
            name: contact.name.trim(),
            email: contact.email?.trim() || undefined,
            phone: contact.phone?.trim() || undefined,
            designation: contact.designation?.trim() || undefined,
            isPrimary: contact.isPrimary,
          })),
      };
      return isNew
        ? api<ClientSummary>('/clients', { method: 'POST', body })
        : api<ClientSummary>(`/clients/${client!.id}`, { method: 'PATCH', body });
    },
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const patchContact = (index: number, patch: Partial<BlankContact>) =>
    setContacts((current) =>
      current.map((contact, i) => (i === index ? { ...contact, ...patch } : contact)),
    );

  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={isNew ? 'Add a client' : `Edit ${client?.name ?? 'client'}`}
      footer={
        <button
          type="submit"
          form="client-form"
          disabled={save.isPending || !name.trim()}
          className="btn-primary w-full"
        >
          {save.isPending ? <Spinner /> : null}
          {save.isPending ? 'Saving' : isNew ? 'Add client' : 'Save changes'}
        </button>
      }
    >
      <form
        id="client-form"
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
          <label htmlFor="cl-name" className="label">
            Client name
          </label>
          <input
            id="cl-name"
            required
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            className="input mt-1.5"
            placeholder="Vedanta Retail"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="cl-industry" className="label">
              Industry
            </label>
            <input
              id="cl-industry"
              value={industry}
              onChange={(event) => setIndustry(event.target.value)}
              className="input mt-1.5"
              placeholder="Retail"
            />
          </div>
          <div>
            <label htmlFor="cl-website" className="label">
              Website
            </label>
            <input
              id="cl-website"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              className="input mt-1.5"
              placeholder="vedantaretail.com"
            />
          </div>
        </div>

        <fieldset>
          <legend className="label">Contacts</legend>
          <p className="mt-1 text-[12px] font-medium text-muted">
            The primary contact is who client requests get logged against.
          </p>

          <div className="mt-2 space-y-3">
            {contacts.map((contact, index) => (
              <div key={contact.id ?? index} className="rounded-field border border-line p-3">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`ct-name-${index}`} className="label">
                      Name
                    </label>
                    <input
                      id={`ct-name-${index}`}
                      value={contact.name}
                      onChange={(event) => patchContact(index, { name: event.target.value })}
                      className="input mt-1.5"
                    />
                  </div>
                  <div>
                    <label htmlFor={`ct-role-${index}`} className="label">
                      Designation
                    </label>
                    <input
                      id={`ct-role-${index}`}
                      value={contact.designation ?? ''}
                      onChange={(event) =>
                        patchContact(index, { designation: event.target.value })
                      }
                      className="input mt-1.5"
                    />
                  </div>
                  <div>
                    <label htmlFor={`ct-email-${index}`} className="label">
                      Email
                    </label>
                    <input
                      id={`ct-email-${index}`}
                      type="email"
                      value={contact.email ?? ''}
                      onChange={(event) => patchContact(index, { email: event.target.value })}
                      className="input mt-1.5"
                    />
                  </div>
                  <div>
                    <label htmlFor={`ct-phone-${index}`} className="label">
                      Phone
                    </label>
                    <input
                      id={`ct-phone-${index}`}
                      type="tel"
                      value={contact.phone ?? ''}
                      onChange={(event) => patchContact(index, { phone: event.target.value })}
                      className="input mt-1.5"
                    />
                  </div>
                </div>

                <div className="mt-2.5 flex items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="radio"
                      name="primary-contact"
                      className="h-4 w-4 accent-accent"
                      checked={contact.isPrimary}
                      onChange={() =>
                        setContacts((current) =>
                          current.map((c, i) => ({ ...c, isPrimary: i === index })),
                        )
                      }
                    />
                    Primary contact
                  </label>
                  {contacts.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setContacts((current) => current.filter((_, i) => i !== index))
                      }
                      className="ml-auto text-xs font-semibold text-bad-ink hover:underline"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setContacts((current) => [...current, emptyContact()])}
            className="btn-secondary mt-2.5 h-10 px-3 text-xs"
          >
            <PlusIcon size={15} />
            Add another contact
          </button>
        </fieldset>

        <div>
          <label htmlFor="cl-notes" className="label">
            Notes
          </label>
          <textarea
            id="cl-notes"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5"
            placeholder="How they prefer to be contacted, billing quirks, anything worth knowing."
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
