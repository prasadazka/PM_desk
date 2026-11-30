import type { TeamSummary, UserSummary } from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Sheet } from '../components/Sheet';
import { Spinner } from '../components/Spinner';
import { PlusIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';

export function TeamsPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<TeamSummary | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Archiving is one-way from the UI, so it waits on a confirmation. */
  const [archiving, setArchiving] = useState<TeamSummary | null>(null);

  const teamsQuery = useQuery({
    queryKey: ['teams'],
    queryFn: () => api<TeamSummary[]>('/teams'),
  });

  const archive = useMutation({
    mutationFn: (id: string) => api<void>(`/teams/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setArchiving(null);
      void queryClient.invalidateQueries({ queryKey: ['teams'] });
      // People cards list their teams, so they go stale too when one is
      // archived — without this the team lingers on the People page.
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (cause) => {
      setArchiving(null);
      setError(describe(cause));
    },
  });

  return (
    <>
      <PageHeader
        title="Teams"
        subtitle="Groups that projects get assigned to."
        action={
          can('team.manage') ? (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="btn-primary hidden lg:inline-flex"
            >
              <PlusIcon size={18} />
              New team
            </button>
          ) : undefined
        }
      />

      <div className="px-4 pt-4 lg:px-6">
        {error ? (
          <div className="mb-3">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}

        {teamsQuery.isPending ? (
          <div className="flex justify-center py-12 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}

        {teamsQuery.isError ? <Alert tone="error">{describe(teamsQuery.error)}</Alert> : null}

        {teamsQuery.isSuccess && teamsQuery.data.length === 0 ? (
          <p className="py-10 text-center text-sm font-medium text-muted">
            No teams yet.
          </p>
        ) : null}

        <div className="grid gap-2.5 pb-6 sm:grid-cols-2 xl:grid-cols-3">
          {(teamsQuery.data ?? []).map((team) => (
            <article key={team.id} className="card p-4">
              <h2 className="text-[15px] font-semibold -tracking-[0.2px]">{team.name}</h2>
              <p className="mt-1 text-xs font-medium text-muted">
                {team.memberCount} {team.memberCount === 1 ? 'member' : 'members'}
                {team.lead ? ` · led by ${team.lead.name}` : ' · no lead'}
              </p>
              {team.description ? (
                <p className="mt-2 text-[13px] leading-relaxed text-muted">
                  {team.description}
                </p>
              ) : null}

              {can('team.manage') ? (
                <div className="mt-3 flex gap-2 border-t border-hairline pt-3">
                  <button
                    type="button"
                    onClick={() => setEditing(team)}
                    className="btn-secondary h-10 px-3 text-xs"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={archive.isPending}
                    onClick={() => setArchiving(team)}
                    className="btn-danger h-10 px-3 text-xs"
                  >
                    Archive
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>

      {can('team.manage') ? (
        <button
          type="button"
          onClick={() => setEditing('new')}
          aria-label="Create a team"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </button>
      ) : null}

      <ConfirmDialog
        open={archiving !== null}
        title={`Archive ${archiving?.name ?? 'this team'}?`}
        description="It disappears from the list and from team pickers. There is no way to bring it back from here, though its history still resolves."
        confirmLabel="Archive"
        busy={archive.isPending}
        onConfirm={() => archiving && archive.mutate(archiving.id)}
        onCancel={() => setArchiving(null)}
      />

      <TeamSheet
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void queryClient.invalidateQueries({ queryKey: ['teams'] });
          void queryClient.invalidateQueries({ queryKey: ['users'] });
        }}
      />
    </>
  );
}

function TeamSheet({
  target,
  onClose,
  onSaved,
}: {
  target: TeamSummary | 'new' | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = target === 'new';
  const team = target && target !== 'new' ? target : null;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [leadId, setLeadId] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const peopleQuery = useQuery({
    queryKey: ['users', 'active'],
    queryFn: () => api<UserSummary[]>('/users?status=active'),
    enabled: target !== null,
  });

  // Members live on the detail endpoint, not the summary, so the form loads
  // them when an existing team is opened.
  const detailQuery = useQuery({
    queryKey: ['team', team?.id],
    queryFn: () =>
      api<{ members: { id: string; isLead: boolean }[]; lead: { id: string } | null }>(
        `/teams/${team!.id}`,
      ),
    enabled: Boolean(team?.id),
  });

  useEffect(() => {
    if (!target) return;
    setError(null);
    if (isNew) {
      setName('');
      setDescription('');
      setLeadId('');
      setMemberIds([]);
    } else if (team) {
      setName(team.name);
      setDescription(team.description ?? '');
      setLeadId(team.lead?.id ?? '');
    }
  }, [target, isNew, team]);

  useEffect(() => {
    if (detailQuery.data) {
      setMemberIds(detailQuery.data.members.map((member) => member.id));
    }
  }, [detailQuery.data]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        description: description.trim() || undefined,
        leadId: leadId || undefined,
        memberIds,
      };
      return isNew
        ? api<TeamSummary>('/teams', { method: 'POST', body })
        : api<TeamSummary>(`/teams/${team!.id}`, { method: 'PATCH', body });
    },
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const people = peopleQuery.data ?? [];

  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={isNew ? 'Create a team' : `Edit ${team?.name ?? 'team'}`}
      footer={
        <button
          type="submit"
          form="team-form"
          disabled={save.isPending || !name.trim()}
          className="btn-primary w-full"
        >
          {save.isPending ? <Spinner /> : null}
          {save.isPending ? 'Saving' : isNew ? 'Create team' : 'Save changes'}
        </button>
      }
    >
      <form
        id="team-form"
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
          <label htmlFor="team-name" className="label">
            Team name
          </label>
          <input
            id="team-name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input mt-1.5"
            placeholder="Development"
          />
        </div>

        <div>
          <label htmlFor="team-description" className="label">
            What they handle
          </label>
          <textarea
            id="team-description"
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5"
          />
        </div>

        <div>
          <label htmlFor="team-lead" className="label">
            Team lead
          </label>
          <select
            id="team-lead"
            value={leadId}
            onChange={(event) => setLeadId(event.target.value)}
            className="input mt-1.5"
          >
            <option value="">No lead</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[11px] font-medium text-muted">
            The lead is always counted as a member.
          </p>
        </div>

        <fieldset>
          <legend className="label">Members</legend>
          {peopleQuery.isPending ? (
            <div className="py-4 text-muted">
              <Spinner className="h-4 w-4" />
            </div>
          ) : (
            <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
              {people.map((person) => {
                const checked = memberIds.includes(person.id);
                return (
                  <label
                    key={person.id}
                    className={`flex cursor-pointer items-center gap-3 rounded-field border px-3 py-2.5 ${
                      checked ? 'border-accent bg-accent-soft' : 'border-line bg-surface'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-accent"
                      checked={checked}
                      onChange={(event) =>
                        setMemberIds((current) =>
                          event.target.checked
                            ? [...current, person.id]
                            : current.filter((id) => id !== person.id),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold">{person.name}</span>
                      <span className="block truncate text-[11px] font-medium text-muted">
                        {person.designation ?? person.email}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>
      </form>
    </Sheet>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
