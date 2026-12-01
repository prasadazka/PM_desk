import type {
  Role,
  TeamSummary,
  TempCredentialResponse,
  UserSummary,
} from '@pm-desk/types';
import { ASSIGNABLE_ROLES, ROLE_LABELS, canAssignRole } from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CredentialHandover } from '../components/CredentialHandover';
import { PageHeader } from '../components/AppShell';
import { RoleBadge } from '../components/RoleBadge';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { PlusIcon, SearchIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useAuth } from '../lib/auth';

type StatusFilter = 'active' | 'inactive' | 'all';

export function PeoplePage() {
  const { user, can } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('active');
  const [createOpen, setCreateOpen] = useState(false);
  const [credential, setCredential] = useState<TempCredentialResponse | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  /** Confirmation for an action that changes nothing visible on the card. */
  const [notice, setNotice] = useState<string | null>(null);
  /** Set while a deactivation is waiting to be confirmed. Restoring needs no confirm. */
  const [deactivating, setDeactivating] = useState<UserSummary | null>(null);
  /** Set while a password reset is waiting to be confirmed. */
  const [resetting, setResetting] = useState<UserSummary | null>(null);
  /** Which action produced the credential on screen, so the wording fits. */
  const [credentialIntent, setCredentialIntent] = useState<'created' | 'reset'>('created');

  const assignable = user ? ASSIGNABLE_ROLES[user.role] : [];

  const usersQuery = useQuery({
    queryKey: ['users', status],
    queryFn: () => api<UserSummary[]>(`/users?status=${status}`),
  });

  const teamsQuery = useQuery({
    queryKey: ['teams'],
    queryFn: () => api<TeamSummary[]>('/teams'),
    enabled: can('team.read'),
  });

  // Filtering the fetched list client-side keeps typing instant; at 50–100
  // users there is nothing to gain from a round trip per keystroke.
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return usersQuery.data ?? [];
    return (usersQuery.data ?? []).filter((row) =>
      [row.name, row.email, row.designation ?? '']
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [usersQuery.data, search]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['users'] });

  const setActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api<UserSummary>(`/users/${id}/active`, { method: 'PATCH', body: { isActive } }),
    onSuccess: () => {
      setDeactivating(null);
      invalidate();
    },
    onError: (cause) => {
      setDeactivating(null);
      setRowError(describe(cause));
    },
  });

  const resetPassword = useMutation({
    mutationFn: (id: string) =>
      api<TempCredentialResponse>(`/users/${id}/reset-password`, { method: 'POST' }),
    onSuccess: (result) => {
      setResetting(null);
      setCredentialIntent('reset');
      setCredential(result);
      invalidate();
    },
    onError: (cause) => {
      setResetting(null);
      setRowError(describe(cause));
    },
  });

  const unlock = useMutation({
    mutationFn: (id: string) => api<UserSummary>(`/users/${id}/unlock`, { method: 'POST' }),
    onSuccess: (result) => {
      setNotice(`Lockout cleared for ${result.name}. They can sign in again now.`);
      invalidate();
    },
    onError: (cause) => setRowError(describe(cause)),
  });

  return (
    <>
      <PageHeader
        title="People"
        subtitle="Logins are created here. Nobody can sign themselves up."
        action={
          can('user.create') && assignable.length > 0 ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-primary hidden lg:inline-flex"
            >
              <PlusIcon size={18} />
              New login
            </button>
          ) : undefined
        }
      />

      <div className="px-4 pt-4 lg:px-6">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={17} />
            </span>
            <label htmlFor="people-search" className="sr-only">
              Search people
            </label>
            <input
              id="people-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, email or designation"
              className="input pl-10"
            />
          </div>

          <div className="flex gap-1.5" role="group" aria-label="Filter by status">
            {(['active', 'inactive', 'all'] as StatusFilter[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setStatus(option)}
                aria-pressed={status === option}
                className={`h-tap rounded-field px-3.5 text-xs font-semibold capitalize ${
                  status === option
                    ? 'bg-ink text-white'
                    : 'border border-line bg-surface text-muted'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        {rowError ? (
          <div className="mt-3">
            <Alert tone="error">{rowError}</Alert>
          </div>
        ) : null}

        {notice ? (
          <div className="mt-3">
            <Alert tone="success">{notice}</Alert>
          </div>
        ) : null}

        <div className="mt-4 space-y-2.5 pb-6">
          {usersQuery.isPending ? (
            <div className="flex justify-center py-12 text-muted">
              <Spinner className="h-5 w-5" />
            </div>
          ) : null}

          {usersQuery.isError ? (
            <Alert tone="error">{describe(usersQuery.error)}</Alert>
          ) : null}

          {usersQuery.isSuccess && visible.length === 0 ? (
            <p className="py-10 text-center text-sm font-medium text-muted">
              No one matches that.
            </p>
          ) : null}

          {visible.map((row) => (
            <PersonCard
              key={row.id}
              person={row}
              isSelf={row.id === user?.id}
              // The server refuses actions on anyone whose role you could not
              // have created — a manager gets 403 on an admin. Mirroring that
              // here so the UI never offers a button that is going to fail.
              canDeactivate={
                can('user.deactivate') && !!user && canAssignRole(user.role, row.role)
              }
              canReset={
                can('user.reset_password') && !!user && canAssignRole(user.role, row.role)
              }
              busy={
                setActive.isPending || resetPassword.isPending || unlock.isPending
              }
              onToggleActive={() => {
                if (row.isActive) setDeactivating(row);
                else setActive.mutate({ id: row.id, isActive: true });
              }}
              onReset={() => setResetting(row)}
              onUnlock={() => unlock.mutate(row.id)}
            />
          ))}
        </div>
      </div>

      {/* Mobile: the primary action floats, as on the approved layout. */}
      {can('user.create') && assignable.length > 0 ? (
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          aria-label="Create a login"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      <CreateUserSheet
        open={createOpen}
        assignable={assignable}
        teams={teamsQuery.data ?? []}
        onClose={() => setCreateOpen(false)}
        onCreated={(result) => {
          setCreateOpen(false);
          setCredentialIntent('created');
          setCredential(result);
          invalidate();
        }}
      />

      <ConfirmDialog
        open={deactivating !== null}
        title={`Deactivate ${deactivating?.name ?? ''}?`}
        description="They are signed out straight away and cannot sign in again until an admin restores them. Their history and audit trail stay intact."
        confirmLabel="Deactivate"
        busy={setActive.isPending}
        onConfirm={() =>
          deactivating && setActive.mutate({ id: deactivating.id, isActive: false })
        }
        onCancel={() => setDeactivating(null)}
      />

      <ConfirmDialog
        open={resetting !== null}
        title={`Reset the password for ${resetting?.name ?? ''}?`}
        description="Their current password stops working immediately and they are signed out of every device. You will get a new temporary password to hand over, shown only once."
        confirmLabel="Reset password"
        busy={resetPassword.isPending}
        onConfirm={() => resetting && resetPassword.mutate(resetting.id)}
        onCancel={() => setResetting(null)}
      />

      {/* Not dismissible: the password is shown once, and a stray Escape or
          backdrop click would lose it for good. */}
      <Sheet
        open={credential !== null}
        onClose={() => setCredential(null)}
        title="Hand over these details"
        closeOnEscape={false}
      >
        {credential ? (
          <CredentialHandover
            credential={credential}
            intent={credentialIntent}
            onDone={() => setCredential(null)}
          />
        ) : null}
      </Sheet>
    </>
  );
}

function PersonCard({
  person,
  isSelf,
  canDeactivate,
  canReset,
  busy,
  onToggleActive,
  onReset,
  onUnlock,
}: {
  person: UserSummary;
  isSelf: boolean;
  canDeactivate: boolean;
  canReset: boolean;
  busy: boolean;
  onToggleActive: () => void;
  onReset: () => void;
  onUnlock: () => void;
}) {
  return (
    <article className="card p-3.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold -tracking-[0.2px]">{person.name}</h2>
            <RoleBadge role={person.role} />
            {!person.isActive ? (
              <span className="chip bg-hold-soft text-hold-ink">Deactivated</span>
            ) : null}
            {person.mustChangePassword ? (
              <span className="chip bg-warn-soft text-warn-ink">Password pending</span>
            ) : null}
            {person.lockedUntil ? (
              <span className="chip bg-bad-soft text-bad-ink">Locked out</span>
            ) : null}
          </div>
          <p className="mt-1 break-all text-xs font-medium text-muted">{person.email}</p>
          <p className="mt-1 text-xs font-medium text-muted">
            {person.designation ?? 'No designation'}
            {person.teams.length > 0
              ? ` · ${person.teams.map((team) => team.name).join(', ')}`
              : ''}
          </p>
          <p className="mt-1 text-[12px] font-medium text-muted">
            {person.lastLoginAt
              ? `Last signed in ${formatDateTime(person.lastLoginAt)}`
              : 'Never signed in'}
          </p>
        </div>
      </div>

      {(canReset || canDeactivate) && !isSelf ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-hairline pt-3">
          {canReset ? (
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="btn-secondary h-10 px-3 text-xs"
            >
              Reset password
            </button>
          ) : null}
          {/* Only offered when there is a lock to clear — otherwise the button
              does nothing visible and looks broken. */}
          {canReset && person.lockedUntil ? (
            <button
              type="button"
              disabled={busy}
              onClick={onUnlock}
              className="btn-secondary h-10 px-3 text-xs"
            >
              Clear lockout
            </button>
          ) : null}
          {canDeactivate ? (
            <button
              type="button"
              disabled={busy}
              onClick={onToggleActive}
              className={`h-10 px-3 text-xs ${
                person.isActive ? 'btn-danger' : 'btn-secondary'
              }`}
            >
              {person.isActive ? 'Deactivate' : 'Restore'}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function CreateUserSheet({
  open,
  assignable,
  teams,
  onClose,
  onCreated,
}: {
  open: boolean;
  assignable: readonly Role[];
  teams: TeamSummary[];
  onClose: () => void;
  onCreated: (result: TempCredentialResponse) => void;
}) {
  // Least privileged first, so the dangerous option is never the default and
  // never the one sitting at the top of the list. An admin creating a login is
  // almost always adding a team member, not another admin.
  const ROLE_ORDER: Role[] = ['MEMBER', 'MANAGER', 'FINANCE', 'ADMIN'];
  const options = ROLE_ORDER.filter((option) => assignable.includes(option));
  const initialRole: Role = options[0] ?? 'MEMBER';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>(initialRole);
  const [designation, setDesignation] = useState('');
  const [phone, setPhone] = useState('');
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api<TempCredentialResponse>('/users', {
        method: 'POST',
        body: {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role,
          designation: designation.trim() || undefined,
          phone: phone.trim() || undefined,
          teamIds: teamIds.length > 0 ? teamIds : undefined,
        },
      }),
    onSuccess: (result) => {
      reset();
      onCreated(result);
    },
    onError: (cause) => setError(describe(cause)),
  });

  const reset = () => {
    setName('');
    setEmail('');
    setRole(initialRole);
    setDesignation('');
    setPhone('');
    setTeamIds([]);
    setError(null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    // A second click can land before React has re-rendered the disabled
    // button, so the guard lives here too.
    if (create.isPending) return;
    setError(null);
    create.mutate();
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Create a login"
      description="They get a temporary password you hand over, and must change it at first sign-in."
      footer={
        <button
          type="submit"
          form="create-user"
          disabled={create.isPending || !name.trim() || !email.trim()}
          className="btn-primary w-full"
        >
          {create.isPending ? <Spinner /> : null}
          {create.isPending ? 'Creating' : 'Create login'}
        </button>
      }
    >
      <form id="create-user" onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div>
          <label htmlFor="cu-name" className="label">
            Full name
          </label>
          <input
            id="cu-name"
            required
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            className="input mt-1.5"
          />
        </div>

        <div>
          <label htmlFor="cu-email" className="label">
            Work email
          </label>
          <input
            id="cu-email"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              // The old complaint is about the old address, so it goes as
              // soon as the address changes.
              setError(null);
            }}
            className="input mt-1.5"
            placeholder="name@azkashine.com"
          />
        </div>

        <div>
          <label htmlFor="cu-role" className="label">
            Role
          </label>
          <select
            id="cu-role"
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
            className="input mt-1.5"
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {ROLE_LABELS[option]}
              </option>
            ))}
          </select>
          {options.length === 1 ? (
            <p className="mt-1.5 text-[12px] font-medium text-muted">
              Only an admin can create manager, finance or admin logins.
            </p>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="cu-designation" className="label">
              Designation
            </label>
            <input
              id="cu-designation"
              value={designation}
              onChange={(event) => setDesignation(event.target.value)}
              className="input mt-1.5"
              placeholder="Frontend developer"
            />
          </div>
          <div>
            <label htmlFor="cu-phone" className="label">
              Phone
            </label>
            <input
              id="cu-phone"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="input mt-1.5"
            />
          </div>
        </div>

        {teams.length > 0 ? (
          <fieldset>
            <legend className="label">Teams</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {teams.map((team) => {
                const checked = teamIds.includes(team.id);
                return (
                  <label
                    key={team.id}
                    className={`flex h-10 cursor-pointer items-center gap-2 rounded-field border px-3 text-xs font-semibold ${
                      checked
                        ? 'border-accent bg-accent-soft text-accent-strong'
                        : 'border-field bg-surface text-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-accent"
                      checked={checked}
                      onChange={(event) =>
                        setTeamIds((current) =>
                          event.target.checked
                            ? [...current, team.id]
                            : current.filter((id) => id !== team.id),
                        )
                      }
                    />
                    {team.name}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}
      </form>
    </Sheet>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}

