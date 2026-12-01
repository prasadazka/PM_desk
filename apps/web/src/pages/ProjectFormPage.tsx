import type {
  BillingModel,
  ClientSummary,
  Priority,
  ProjectDetail,
  ProjectStatus,
  ProjectTagSummary,
  ProjectType,
  TeamSummary,
  UserSummary,
} from '@pm-desk/types';
import {
  BILLING_MODELS,
  BILLING_MODEL_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import { Spinner } from '../components/Spinner';
import { ApiError, api } from '../lib/api';

/** `<input type="date">` wants YYYY-MM-DD, and gives it back the same way. */
function asDateInput(iso: string | null): string {
  return iso ? iso.slice(0, 10) : '';
}

export function ProjectFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    description: '',
    clientId: '',
    managerId: '',
    teamId: '',
    type: 'NEW_BUILD' as ProjectType,
    status: 'PLANNING' as ProjectStatus,
    priority: 'P2' as Priority,
    startDate: '',
    plannedEndDate: '',
    revisedEndDate: '',
    budgetRupees: '',
    billingModel: 'FIXED' as BillingModel,
    /** Blank means "work it out from the milestones". */
    progressOverride: '',
  });
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);

  const clients = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientSummary[]>('/clients?status=active'),
  });
  const people = useQuery({
    queryKey: ['users', 'active'],
    queryFn: () => api<UserSummary[]>('/users?status=active'),
  });
  const teams = useQuery({ queryKey: ['teams'], queryFn: () => api<TeamSummary[]>('/teams') });
  const tags = useQuery({ queryKey: ['tags'], queryFn: () => api<ProjectTagSummary[]>('/tags') });

  const existing = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<ProjectDetail>(`/projects/${id}`),
    enabled: !isNew,
  });

  // The real next code, so the hint cannot go stale.
  const nextCode = useQuery({
    queryKey: ['project-next-code'],
    queryFn: () => api<{ code: string }>('/projects/meta/next-code'),
    enabled: isNew,
    staleTime: 0,
  });

  useEffect(() => {
    const project = existing.data;
    if (!project) return;
    setForm({
      code: project.code,
      name: project.name,
      description: project.description ?? '',
      clientId: project.client.id,
      managerId: project.manager.id,
      teamId: project.team?.id ?? '',
      type: project.type,
      status: project.status,
      priority: project.priority,
      startDate: asDateInput(project.startDate),
      plannedEndDate: asDateInput(project.plannedEndDate),
      revisedEndDate: asDateInput(project.revisedEndDate),
      budgetRupees:
        project.budgetAllocatedMinor !== null
          ? String(Math.round(project.budgetAllocatedMinor / 100))
          : '',
      billingModel: project.billingModel,
      progressOverride:
        project.progressOverride !== null ? String(project.progressOverride) : '',
    });
    setTagIds(project.tags.map((tag) => tag.id));
    setMemberIds(project.members.map((member) => member.id));
  }, [existing.data]);

  const patch = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...(isNew && form.code ? { code: form.code } : {}),
        ...(!isNew ? { code: form.code } : {}),
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        clientId: form.clientId,
        managerId: form.managerId,
        teamId: form.teamId || null,
        type: form.type,
        status: form.status,
        priority: form.priority,
        startDate: form.startDate,
        plannedEndDate: form.plannedEndDate,
        revisedEndDate: form.revisedEndDate || null,
        // Money crosses the wire in paise, never as a float.
        budgetAllocatedMinor: form.budgetRupees
          ? Math.round(Number(form.budgetRupees) * 100)
          : null,
        billingModel: form.billingModel,
        // Blank clears the override and hands progress back to the milestones.
        progressOverride:
          form.progressOverride.trim() === '' ? null : Number(form.progressOverride),
        tagIds,
        members: memberIds.map((userId) => ({ userId })),
      };
      return isNew
        ? api<ProjectDetail>('/projects', { method: 'POST', body })
        : api<ProjectDetail>(`/projects/${id}`, { method: 'PATCH', body });
    },
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
      navigate(`/projects/${project.id}`, { replace: true });
    },
    onError: (cause) => setError(describe(cause)),
  });

  const managers = (people.data ?? []).filter(
    (person) => person.role === 'ADMIN' || person.role === 'MANAGER',
  );

  /**
   * Named rather than a bare boolean, so a disabled submit can say what it is
   * waiting for. A greyed-out button with no reason is a dead end.
   */
  const missing = [
    !form.name.trim() && 'a project name',
    !form.clientId && 'a client',
    !form.managerId && 'a manager',
    !form.startDate && 'a start date',
    !form.plannedEndDate && 'a planned end date',
  ].filter((item): item is string => Boolean(item));
  const ready = missing.length === 0;

  if (!isNew && existing.isPending) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={isNew ? 'New project' : `Edit ${form.code}`}
        subtitle={isNew ? 'A code is generated if you leave it blank.' : form.name}
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          setError(null);
          save.mutate();
        }}
        className="max-w-3xl space-y-4 px-4 pb-10 pt-4 lg:px-6"
        noValidate
      >
        {error ? <Alert tone="error">{error}</Alert> : null}

        <section className="card space-y-4 p-4">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            What and who
          </h2>

          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <div>
              <label htmlFor="pr-code" className="label">
                Code
              </label>
              <input
                id="pr-code"
                value={form.code}
                onChange={(event) => patch('code', event.target.value.toUpperCase())}
                className="input mt-1.5 tnum"
                placeholder={isNew ? (nextCode.data?.code ?? 'auto') : undefined}
                aria-describedby={isNew ? 'pr-code-hint' : undefined}
              />
              {isNew ? (
                <p id="pr-code-hint" className="mt-1.5 text-[12px] font-medium text-muted">
                  {nextCode.data
                    ? `Leave blank for ${nextCode.data.code}.`
                    : 'Leave blank to generate one.'}
                </p>
              ) : null}
            </div>
            <div>
              <label htmlFor="pr-name" className="label label-required">
                Project name
              </label>
              <input
                id="pr-name"
                required
                value={form.name}
                onChange={(event) => patch('name', event.target.value)}
                className="input mt-1.5"
                placeholder="Shopify storefront rebuild"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pr-client" className="label label-required">
                Client
              </label>
              <select
                id="pr-client"
                required
                value={form.clientId}
                onChange={(event) => patch('clientId', event.target.value)}
                className="input mt-1.5"
              >
                <option value="">Choose a client…</option>
                {(clients.data ?? []).map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </select>
              {clients.isSuccess && clients.data.length === 0 ? (
                <p className="mt-1.5 text-[12px] font-medium text-warn-ink">
                  No clients yet — add one first.
                </p>
              ) : null}
            </div>
            <div>
              <label htmlFor="pr-manager" className="label label-required">
                Manager
              </label>
              <select
                id="pr-manager"
                required
                value={form.managerId}
                onChange={(event) => patch('managerId', event.target.value)}
                className="input mt-1.5"
              >
                <option value="">Choose a manager…</option>
                {managers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[12px] font-medium text-muted">
                They are added to the project as lead automatically.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="pr-team" className="label">
                Team
              </label>
              <select
                id="pr-team"
                value={form.teamId}
                onChange={(event) => patch('teamId', event.target.value)}
                className="input mt-1.5"
              >
                <option value="">No team</option>
                {(teams.data ?? []).map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pr-type" className="label">
                Type
              </label>
              <select
                id="pr-type"
                value={form.type}
                onChange={(event) => patch('type', event.target.value as ProjectType)}
                className="input mt-1.5"
              >
                {PROJECT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PROJECT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pr-priority" className="label">
                Priority
              </label>
              <select
                id="pr-priority"
                value={form.priority}
                onChange={(event) => patch('priority', event.target.value as Priority)}
                className="input mt-1.5"
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {PRIORITY_LABELS[priority]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="pr-description" className="label">
              What is being delivered
            </label>
            <textarea
              id="pr-description"
              rows={3}
              value={form.description}
              onChange={(event) => patch('description', event.target.value)}
              className="input mt-1.5 h-auto resize-none py-2.5"
            />
          </div>
        </section>

        <section className="card space-y-4 p-4">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            Dates and state
          </h2>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="pr-start" className="label label-required">
                Start
              </label>
              <input
                id="pr-start"
                type="date"
                required
                value={form.startDate}
                onChange={(event) => patch('startDate', event.target.value)}
                className="input mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="pr-planned" className="label label-required">
                Planned end
              </label>
              <input
                id="pr-planned"
                type="date"
                required
                value={form.plannedEndDate}
                onChange={(event) => patch('plannedEndDate', event.target.value)}
                className="input mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="pr-revised" className="label">
                Revised end
              </label>
              <input
                id="pr-revised"
                type="date"
                value={form.revisedEndDate}
                onChange={(event) => patch('revisedEndDate', event.target.value)}
                className="input mt-1.5"
              />
              <p className="mt-1.5 text-[12px] font-medium text-muted">
                Only when a deadline moves. The gap is recorded as slip.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="pr-status" className="label">
              Status
            </label>
            <select
              id="pr-status"
              value={form.status}
              onChange={(event) => patch('status', event.target.value as ProjectStatus)}
              className="input mt-1.5 sm:w-56"
            >
              {PROJECT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {PROJECT_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[12px] font-medium text-muted">
              Health is worked out from the milestones, not set here.
            </p>
          </div>

          <div>
            <label htmlFor="pr-progress" className="label">
              Progress override (%)
            </label>
            <div className="mt-1.5 flex items-center gap-2.5">
              <input
                id="pr-progress"
                type="number"
                min={0}
                max={100}
                step={1}
                value={form.progressOverride}
                onChange={(event) => patch('progressOverride', event.target.value)}
                className="input tnum sm:w-32"
                placeholder="auto"
                aria-describedby="pr-progress-hint"
              />
              {form.progressOverride !== '' ? (
                <button
                  type="button"
                  onClick={() => patch('progressOverride', '')}
                  className="btn-secondary h-10 px-3 text-xs"
                >
                  Back to automatic
                </button>
              ) : null}
            </div>
            <p id="pr-progress-hint" className="mt-1.5 text-[12px] font-medium text-muted">
              {existing.data && existing.data.milestoneCount > 0
                ? `Leave blank to use the milestones (${existing.data.milestonesDone} of ${existing.data.milestoneCount} done).`
                : 'Leave blank to work it out from the milestones.'}
            </p>
          </div>
        </section>

        <section className="card space-y-4 p-4">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            Commercials
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pr-budget" className="label">
                Budget allocated (₹)
              </label>
              <input
                id="pr-budget"
                type="number"
                min={0}
                step={1}
                value={form.budgetRupees}
                onChange={(event) => patch('budgetRupees', event.target.value)}
                className="input mt-1.5 tnum"
                placeholder="700000"
              />
              <p className="mt-1.5 text-[12px] font-medium text-muted">
                Spend tracking arrives with the budget module.
              </p>
            </div>
            <div>
              <label htmlFor="pr-billing" className="label">
                Billing
              </label>
              <select
                id="pr-billing"
                value={form.billingModel}
                onChange={(event) => patch('billingModel', event.target.value as BillingModel)}
                className="input mt-1.5"
              >
                {BILLING_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {BILLING_MODEL_LABELS[model]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="card space-y-4 p-4">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
            Tags and people
          </h2>

          <fieldset className="min-w-0">
            <legend className="label">Tags</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(tags.data ?? []).map((tag) => {
                const on = tagIds.includes(tag.id);
                return (
                  <label
                    key={tag.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold lowercase ${
                      on
                        ? 'border-accent bg-accent-soft text-accent-strong'
                        : 'border-line bg-surface text-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-accent"
                      checked={on}
                      onChange={(event) =>
                        setTagIds((current) =>
                          event.target.checked
                            ? [...current, tag.id]
                            : current.filter((t) => t !== tag.id),
                        )
                      }
                    />
                    {tag.name}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="label">Who is on it</legend>
            <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
              {(people.data ?? []).map((person) => {
                const on = memberIds.includes(person.id);
                const isManager = person.id === form.managerId;
                return (
                  <label
                    key={person.id}
                    className={`flex cursor-pointer items-center gap-3 rounded-field border px-3 py-2.5 ${
                      on || isManager ? 'border-accent bg-accent-soft' : 'border-line bg-surface'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-accent"
                      checked={on || isManager}
                      disabled={isManager}
                      onChange={(event) =>
                        setMemberIds((current) =>
                          event.target.checked
                            ? [...current, person.id]
                            : current.filter((m) => m !== person.id),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold">{person.name}</span>
                      <span className="block truncate text-[12px] font-medium text-muted">
                        {isManager ? 'Manager · always on the project' : (person.designation ?? person.email)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </section>

        <div>
          {!ready ? (
            <p className="mb-2 text-[12px] font-medium text-warn-ink">
              Still needed: {missing.join(', ')}.
            </p>
          ) : null}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => navigate(isNew ? '/projects' : `/projects/${id}`)}
              className="btn-secondary flex-1 sm:flex-none sm:px-6"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={save.isPending || !ready}
              className="btn-primary flex-1 sm:flex-none sm:px-6"
            >
              {save.isPending ? <Spinner /> : null}
              {save.isPending ? 'Saving' : isNew ? 'Create project' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
