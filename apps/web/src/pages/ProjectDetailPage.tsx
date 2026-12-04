import type {
  ProjectBudgetSummary,
  MilestoneStatus,
  MilestoneSummary,
  ProjectDetail,
  TaskStatus,
  TaskSummary,
  TicketSummary,
  UserSummary,
} from '@pm-desk/types';
import {
  BILLING_MODEL_LABELS,
  MILESTONE_STATUSES,
  MILESTONE_STATUS_LABELS,
  PROJECT_MEMBER_ROLE_LABELS,
  PROJECT_TYPE_LABELS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  formatMinor,
  formatMinutes,
} from '@pm-desk/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  HealthBadge,
  MilestoneBadge,
  PriorityBadge,
  ProgressBar,
  StatusBadge,
  TagChip,
  formatDay,
} from '../components/HealthBadge';
import { ProjectWorkspace } from '../components/ProjectWorkspace';
import { Sheet } from '../components/Sheet';
import { ChannelChip, TicketAge, TicketStatusBadge } from '../components/TicketBadges';
import { Spinner } from '../components/Spinner';
import { CheckIcon, PlusIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';

export function ProjectDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [editingMilestone, setEditingMilestone] = useState<MilestoneSummary | 'new' | null>(null);
  const [removing, setRemoving] = useState<MilestoneSummary | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const projectQuery = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<ProjectDetail>(`/projects/${id}`),
  });

  const budgetQuery = useQuery({
    queryKey: ['budget-summary', id],
    queryFn: () => api<ProjectBudgetSummary[]>(`/budget/summary?projectId=${id}`),
    enabled: can('budget.view'),
  });

  const ticketsQuery = useQuery({
    queryKey: ['tickets', `projectId=${id}`],
    queryFn: () => api<TicketSummary[]>(`/tickets?projectId=${id}&bucket=all`),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['project', id] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
  };

  const toggleDone = useMutation({
    mutationFn: ({ milestone, done }: { milestone: MilestoneSummary; done: boolean }) =>
      api<MilestoneSummary>(`/projects/${id}/milestones/${milestone.id}`, {
        method: 'PATCH',
        body: { status: done ? 'DONE' : 'PENDING' },
      }),
    onSuccess: refresh,
    onError: (cause) => setError(describe(cause)),
  });

  const removeMilestone = useMutation({
    mutationFn: (milestoneId: string) =>
      api<void>(`/projects/${id}/milestones/${milestoneId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: (cause) => {
      setRemoving(null);
      setError(describe(cause));
    },
  });

  const archive = useMutation({
    mutationFn: () => api<void>(`/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate('/projects', { replace: true });
    },
    onError: (cause) => {
      setArchiving(false);
      setError(describe(cause));
    },
  });

  const restore = useMutation({
    mutationFn: () => api<void>(`/projects/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      setRestoring(false);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['project', id] });
    },
    onError: (cause) => {
      setRestoring(false);
      setError(describe(cause));
    },
  });

  if (projectQuery.isPending) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  if (projectQuery.isError) {
    return (
      <div className="px-4 pt-6 lg:px-6">
        <Alert tone="error">{describe(projectQuery.error)}</Alert>
        <Link to="/projects" className="btn-secondary mt-4">
          Back to projects
        </Link>
      </div>
    );
  }

  const project = projectQuery.data;
  const open = project.milestones.filter((m) => m.status !== 'DONE');
  const done = project.milestones.filter((m) => m.status === 'DONE');

  /**
   * Who a task on this project can be given to: its manager and its members.
   * Being on the project is the same thing as being able to open it, which is
   * what makes a task handed over actually reachable. The manager is listed
   * first and only once — they are often a member as well.
   */
  const projectPeople = [
    { id: project.manager.id, name: project.manager.name },
    ...project.members
      .filter((member) => member.id !== project.manager.id)
      .map((member) => ({ id: member.id, name: member.name })),
  ];

  return (
    <>
      <div className="px-4 pt-5 lg:px-6 lg:pt-6">
        <Link to="/projects" className="text-xs font-semibold text-accent hover:underline">
          ← Projects
        </Link>

        <div className="mt-2 flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="tnum text-[12px] font-bold tracking-[0.5px] text-muted">
              {project.code} · {project.client.name.toUpperCase()}
            </p>
            <h1 className="mt-1 text-xl font-bold -tracking-[0.5px] lg:text-[21px]">
              {project.name}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {project.isArchived ? (
              <span className="chip bg-hold-soft text-hold-ink">Archived</span>
            ) : null}
            <HealthBadge health={project.health} />
            <StatusBadge status={project.status} />
            <PriorityBadge priority={project.priority} />
          </div>
        </div>

        {/* An archived project is here to be read, so every control that
            would change it goes rather than sitting there refusing — except
            the one that un-archives it. */}
        {project.isArchived ? (
          <div className="mt-3">
            <p className="text-[12px] font-medium text-muted">
              This project is archived. Its milestones, tickets, notes and files are
              kept as a record and can still be read, but nothing on it can be changed.
            </p>
            {can('project.restore') ? (
              <button
                type="button"
                onClick={() => setRestoring(true)}
                className="btn-secondary mt-2.5 h-10 px-3 text-xs"
              >
                Restore
              </button>
            ) : null}
          </div>
        ) : null}

        {can('project.update') && !project.isArchived ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={`/projects/${project.id}/edit`} className="btn-secondary h-10 px-3 text-xs">
              Edit project
            </Link>
            {can('project.archive') ? (
              <button
                type="button"
                onClick={() => setArchiving(true)}
                className="btn-danger h-10 px-3 text-xs"
              >
                Archive
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="space-y-4 px-4 pt-4 lg:px-6">
        {error ? <Alert tone="error">{error}</Alert> : null}

        {/* `min-w-0` on both columns: a grid item defaults to `min-width:
            auto`, so a long milestone title or client name stops it shrinking
            and takes the whole page sideways on a phone. */}
        <div className="grid gap-4 lg:grid-cols-[1fr_320px] lg:items-start">
          <div className="min-w-0 space-y-4">
            <section className="card p-4">
              <div className="flex items-baseline gap-3">
                <span
                  data-testid="project-progress"
                  className="tnum text-3xl font-bold -tracking-[1px]"
                >
                  {project.progress}%
                </span>
                <span className="flex-1 text-xs font-medium text-muted">
                  {project.milestonesDone} of {project.milestoneCount} milestones done
                  {project.progressOverride !== null ? ' · set by hand' : ''}
                </span>
              </div>
              <ProgressBar
                value={project.progress}
                health={project.health}
                className="mt-3"
              />

              {project.tags.length > 0 ? (
                <div className="mt-3.5 flex flex-wrap gap-1.5">
                  {project.tags.map((tag) => (
                    <TagChip key={tag.id} name={tag.name} group={tag.group} />
                  ))}
                </div>
              ) : null}

              {project.description ? (
                <p className="mt-3.5 whitespace-pre-line border-t border-hairline pt-3.5 text-[13px] leading-relaxed text-muted">
                  {project.description}
                </p>
              ) : null}
            </section>

            <section className="card">
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <h2 className="flex-1 text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
                  Milestones
                </h2>
                {open.length > 0 ? (
                  <span className="text-[12px] font-semibold text-muted">
                    {open.length} open
                  </span>
                ) : null}
                {can('milestone.manage') && !project.isArchived ? (
                  <button
                    type="button"
                    onClick={() => setEditingMilestone('new')}
                    className="btn-secondary h-9 px-2.5 text-xs"
                  >
                    <PlusIcon size={15} />
                    Add
                  </button>
                ) : null}
              </div>

              {project.milestones.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm font-medium text-muted">
                  No milestones yet. Progress is worked out from these, so add the first one.
                </p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {[...open, ...done].map((milestone) => (
                    <MilestoneRow
                      key={milestone.id}
                      milestone={milestone}
                      projectId={id}
                      people={projectPeople}
                      canManage={can('milestone.manage') && !project.isArchived}
                      canManageTasks={can('task.manage') && !project.isArchived}
                      busy={toggleDone.isPending}
                      onToggle={(doneNow) =>
                        toggleDone.mutate({ milestone, done: doneNow })
                      }
                      onEdit={() => setEditingMilestone(milestone)}
                      onRemove={() => setRemoving(milestone)}
                      onTasksChanged={refresh}
                    />
                  ))}
                </ul>
              )}
            </section>
            <section className="card">
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <h2 className="flex-1 text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
                  Tickets
                </h2>
                <Link to={`/tickets?projectId=${project.id}`} className="text-[12px] font-semibold text-accent hover:underline">
                  Open in Tickets
                </Link>
              </div>

              {(ticketsQuery.data ?? []).length === 0 ? (
                <p className="px-4 py-8 text-center text-sm font-medium text-muted">
                  {ticketsQuery.isPending ? 'Loading…' : 'No tickets on this project.'}
                </p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {(ticketsQuery.data ?? []).map((ticket) => (
                    <li key={ticket.id}>
                      <Link to={`/tickets/${ticket.id}`} className="block px-4 py-3 hover:bg-canvas">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tnum text-[12px] font-semibold text-muted">
                            {ticket.number}
                          </span>
                          <ChannelChip channel={ticket.intakeChannel} source={ticket.source} />
                          <TicketStatusBadge status={ticket.status} />
                          <span className="ml-auto">
                            <TicketAge days={ticket.ageDays} bucket={ticket.ageBucket} />
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] font-semibold">{ticket.title}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <ProjectWorkspace projectId={project.id} readOnly={project.isArchived} />
          </div>

          <div className="min-w-0 space-y-4">
            <section className="card p-4">
              <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
                Key facts
              </h2>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3.5">
                <Fact label="Manager" value={project.manager.name} />
                <Fact label="Team" value={project.team?.name ?? 'None'} />
                <Fact label="Type" value={PROJECT_TYPE_LABELS[project.type]} />
                <Fact label="Billing" value={BILLING_MODEL_LABELS[project.billingModel]} />
                <Fact label="Start" value={formatDay(project.startDate)} />
                <Fact label="Planned end" value={formatDay(project.plannedEndDate)} />
                {project.revisedEndDate ? (
                  <Fact
                    label="Revised end"
                    value={`${formatDay(project.revisedEndDate)}${
                      project.slipDays > 0 ? ` · +${project.slipDays}d` : ''
                    }`}
                    tone="warn"
                  />
                ) : null}
                {project.actualEndDate ? (
                  <Fact label="Actual end" value={formatDay(project.actualEndDate)} />
                ) : null}
                <Fact
                  label="Budget"
                  value={formatMinor(project.budgetAllocatedMinor, project.currency)}
                />
                {/* Spend is only shown to those who may see it. */}
                {budgetQuery.data?.[0] ? (
                  <Fact
                    label={
                      (budgetQuery.data[0].varianceMinor ?? 0) < 0 ? 'Over by' : 'Spent'
                    }
                    value={formatMinor(
                      (budgetQuery.data[0].varianceMinor ?? 0) < 0
                        ? Math.abs(budgetQuery.data[0].varianceMinor ?? 0)
                        : budgetQuery.data[0].spentMinor,
                      project.currency,
                    )}
                    tone={
                      (budgetQuery.data[0].varianceMinor ?? 0) < 0 ? 'warn' : undefined
                    }
                  />
                ) : null}
              </dl>
            </section>

            {project.maintenance ? (
              <section className="card p-4">
                <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
                  Maintenance hours
                </h2>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="tnum text-lg font-bold -tracking-[0.4px]">
                    {formatMinutes(project.maintenance.consumedMinutes)}
                  </span>
                  <span className="text-[12px] font-medium text-muted">
                    of{' '}
                    {project.maintenance.bundledMinutes > 0
                      ? formatMinutes(project.maintenance.bundledMinutes)
                      : 'no bundle'}
                  </span>
                </div>
                {project.maintenance.bundledMinutes > 0 ? (
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-track">
                    <div
                      className={`h-full rounded-full ${
                        project.maintenance.isOverBundle ? 'bg-bad' : 'bg-ok'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (project.maintenance.consumedMinutes /
                              project.maintenance.bundledMinutes) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                ) : null}
                <p
                  className={`mt-2 text-[12px] font-medium ${
                    project.maintenance.isOverBundle ? 'font-semibold text-bad-ink' : 'text-muted'
                  }`}
                >
                  {project.maintenance.isOverBundle
                    ? 'Past the bundled hours — further work is chargeable.'
                    : `${formatMinutes(project.maintenance.remainingMinutes)} left`}{' '}
                  · {project.maintenance.label} ends {formatDay(project.maintenance.periodEnd)}
                </p>
              </section>
            ) : null}

            <section className="card p-4">
              <h2 className="text-[12px] font-bold uppercase tracking-[0.6px] text-muted">
                On this project
              </h2>
              <ul className="mt-3 space-y-2.5">
                {project.members.map((member) => (
                  <li key={member.id} className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-field bg-canvas text-[12px] font-semibold">
                      {member.name
                        .split(' ')
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase())
                        .join('')}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">
                        {member.name}
                      </span>
                      <span className="block truncate text-[12px] font-medium text-muted">
                        {member.designation ?? member.email}
                      </span>
                    </span>
                    <span className="chip bg-hold-soft text-hold-ink">
                      {PROJECT_MEMBER_ROLE_LABELS[member.role]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>

      <MilestoneSheet
        projectId={project.id}
        target={editingMilestone}
        onClose={() => setEditingMilestone(null)}
        onSaved={() => {
          setEditingMilestone(null);
          refresh();
        }}
      />

      <ConfirmDialog
        open={removing !== null}
        title={`Remove "${removing?.title ?? ''}"?`}
        description="The milestone is deleted outright, and the project's progress is recalculated without it."
        confirmLabel="Remove"
        busy={removeMilestone.isPending}
        onConfirm={() => removing && removeMilestone.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />

      <ConfirmDialog
        open={restoring}
        title={`Restore ${project.code}?`}
        description="It goes back into the running list, on hold. Pick its real status from Edit project afterwards — archiving did not record what it was before."
        confirmLabel="Restore"
        cancelLabel="Leave it archived"
        busy={restore.isPending}
        onConfirm={() => restore.mutate()}
        onCancel={() => setRestoring(false)}
      />

      <ConfirmDialog
        open={archiving}
        title={`Archive ${project.code}?`}
        description={
          project.openTicketCount > 0
            ? `This project has ${project.openTicketCount} open ticket${
                project.openTicketCount === 1 ? '' : 's'
              }. Resolve or close them first — archiving would take them off the queue with nobody told.`
            : project.liveContractCount > 0
              ? `This project has ${project.liveContractCount} maintenance contract${
                  project.liveContractCount === 1 ? '' : 's'
                } still live or upcoming, with hours and any overage attached. Remove ${
                  project.liveContractCount === 1 ? 'it' : 'them'
                } first.`
              : 'It disappears from the project list and is marked cancelled. Its closed tickets, contracts and history stay findable.'
        }
        confirmLabel="Archive"
        busy={
          archive.isPending ||
          project.openTicketCount > 0 ||
          project.liveContractCount > 0
        }
        onConfirm={() => archive.mutate()}
        onCancel={() => setArchiving(false)}
      />
    </>
  );
}

function Fact({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'warn';
}) {
  return (
    <div>
      <dt className="text-[12px] font-semibold uppercase tracking-[0.5px] text-muted">
        {label}
      </dt>
      <dd className={`mt-0.5 text-[13px] font-semibold ${tone === 'warn' ? 'text-warn-ink' : ''}`}>
        {value}
      </dd>
    </div>
  );
}

function MilestoneRow({
  milestone,
  projectId,
  people,
  canManage,
  canManageTasks,
  busy,
  onToggle,
  onEdit,
  onRemove,
  onTasksChanged,
}: {
  milestone: MilestoneSummary;
  projectId: string;
  people: { id: string; name: string }[];
  canManage: boolean;
  canManageTasks: boolean;
  busy: boolean;
  onToggle: (done: boolean) => void;
  onEdit: () => void;
  onRemove: () => void;
  onTasksChanged: () => void;
}) {
  const isDone = milestone.status === 'DONE';
  const late = milestone.daysOverdue > 0;

  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3">
      <button
        type="button"
        disabled={!canManage || busy}
        onClick={() => onToggle(!isDone)}
        aria-label={isDone ? `Reopen ${milestone.title}` : `Mark ${milestone.title} done`}
        aria-pressed={isDone}
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
          isDone
            ? 'border-ok bg-ok text-white'
            : 'border-field bg-surface text-transparent hover:border-ok'
        } ${canManage ? 'cursor-pointer' : 'cursor-default'}`}
      >
        <CheckIcon size={13} />
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`text-[13px] font-semibold ${isDone ? 'text-muted line-through' : ''}`}
          >
            {milestone.title}
          </span>
          {milestone.status !== 'PENDING' && milestone.status !== 'DONE' ? (
            <MilestoneBadge status={milestone.status} />
          ) : null}
        </div>

        {milestone.deliverable ? (
          <p className="mt-0.5 text-[12px] font-medium text-muted">{milestone.deliverable}</p>
        ) : null}

        <p className="mt-1 text-[12px] font-medium">
          {/* One date format throughout, however the line reads. */}
          <span className={late ? 'font-bold text-bad-ink' : 'text-muted'}>
            {late
              ? `Due ${formatDay(milestone.dueDate)} · ${milestone.daysOverdue}d overdue`
              : `Due ${formatDay(milestone.dueDate)}`}
          </span>
          {milestone.owner ? (
            <span className="text-muted"> · {milestone.owner.name}</span>
          ) : null}
        </p>

        <TaskList
          projectId={projectId}
          milestone={milestone}
          people={people}
          canManage={canManageTasks}
          onChanged={onTasksChanged}
        />
      </div>

      {canManage ? (
        /* Full width below the content on a phone, inline from `sm` up: side
           by side they left a 320px row about 130px for the milestone title,
           its dates and everything under it. */
        <div className="flex w-full shrink-0 justify-end gap-1 sm:w-auto">
          <button
            type="button"
            onClick={onEdit}
            className="h-9 rounded-field px-2.5 text-xs font-semibold text-muted hover:bg-canvas hover:text-ink"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="h-9 rounded-field px-2.5 text-xs font-semibold text-bad-ink hover:bg-bad-soft"
          >
            Remove
          </button>
        </div>
      ) : null}
    </li>
  );
}

function MilestoneSheet({
  projectId,
  target,
  onClose,
  onSaved,
}: {
  projectId: string;
  target: MilestoneSummary | 'new' | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = target === 'new';
  const milestone = target && target !== 'new' ? target : null;

  const [title, setTitle] = useState('');
  const [deliverable, setDeliverable] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<MilestoneStatus>('PENDING');
  const [ownerId, setOwnerId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const people = useQuery({
    queryKey: ['users', 'active'],
    queryFn: () => api<UserSummary[]>('/users?status=active'),
    enabled: target !== null,
  });

  useEffect(() => {
    if (!target) return;
    setError(null);
    setTitle(milestone?.title ?? '');
    setDeliverable(milestone?.deliverable ?? '');
    setDueDate(milestone ? milestone.dueDate.slice(0, 10) : '');
    setStatus(milestone?.status ?? 'PENDING');
    setOwnerId(milestone?.owner?.id ?? '');
  }, [target, milestone]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(),
        deliverable: deliverable.trim() || undefined,
        dueDate,
        status,
        ownerId: ownerId || null,
      };
      return isNew
        ? api<MilestoneSummary>(`/projects/${projectId}/milestones`, { method: 'POST', body })
        : api<MilestoneSummary>(`/projects/${projectId}/milestones/${milestone!.id}`, {
            method: 'PATCH',
            body,
          });
    },
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={isNew ? 'Add a milestone' : 'Edit milestone'}
      description="Milestones are how progress is worked out. Tasks sit under them as a checklist and do not move the percentage."
      footer={
        <button
          type="submit"
          form="milestone-form"
          disabled={save.isPending || !title.trim() || !dueDate}
          className="btn-primary w-full"
        >
          {save.isPending ? <Spinner /> : null}
          {save.isPending ? 'Saving' : isNew ? 'Add milestone' : 'Save changes'}
        </button>
      }
    >
      <form
        id="milestone-form"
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
          <label htmlFor="ms-title" className="label">
            Title
          </label>
          <input
            id="ms-title"
            required
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setError(null);
            }}
            className="input mt-1.5"
            placeholder="Client UAT sign-off"
          />
        </div>

        <div>
          <label htmlFor="ms-deliverable" className="label">
            What is handed over
          </label>
          <textarea
            id="ms-deliverable"
            rows={2}
            value={deliverable}
            onChange={(event) => setDeliverable(event.target.value)}
            className="input mt-1.5 h-auto resize-none py-2.5"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ms-due" className="label">
              Due date
            </label>
            <input
              id="ms-due"
              type="date"
              required
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className="input mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="ms-status" className="label">
              Status
            </label>
            <select
              id="ms-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as MilestoneStatus)}
              className="input mt-1.5"
            >
              {MILESTONE_STATUSES.map((option) => (
                <option key={option} value={option}>
                  {MILESTONE_STATUS_LABELS[option]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="ms-owner" className="label">
            Owner
          </label>
          <select
            id="ms-owner"
            value={ownerId}
            onChange={(event) => setOwnerId(event.target.value)}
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
      </form>
    </Sheet>
  );
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}

/**
 * The checklist under a milestone.
 *
 * Adding is a single line of text and the Enter key, because this is the thing
 * people do most and anything heavier means they stop doing it. Everything
 * else about a task — who has it, when it is wanted, whether it is blocked —
 * is behind the title, where it does not slow the common case down.
 *
 * Ticking tasks off moves nothing: the project percentage still counts
 * milestones. The count below says "3 of 7" rather than showing a bar, so it
 * cannot be mistaken for progress.
 */
function TaskList({
  projectId,
  milestone,
  people,
  canManage,
  onChanged,
}: {
  projectId: string;
  milestone: MilestoneSummary;
  /** Only the people on this project — see TaskSheet. */
  people: { id: string; name: string }[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<TaskSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const base = `/projects/${projectId}/milestones/${milestone.id}/tasks`;
  const tasks = milestone.tasks;
  const done = tasks.filter((task) => task.status === 'DONE').length;

  const add = useMutation({
    mutationFn: (title: string) =>
      api<TaskSummary>(base, { method: 'POST', body: { title } }),
    onSuccess: () => {
      setDraft('');
      setError(null);
      onChanged();
    },
    onError: (cause) => setError(describe(cause)),
  });

  const toggle = useMutation({
    mutationFn: ({ task, isDone }: { task: TaskSummary; isDone: boolean }) =>
      api<TaskSummary>(`${base}/${task.id}`, {
        method: 'PATCH',
        body: { status: isDone ? 'DONE' : 'PENDING' },
      }),
    onSuccess: onChanged,
    onError: (cause) => setError(describe(cause)),
  });

  const submitDraft = () => {
    const title = draft.trim();
    if (title.length < 2 || add.isPending) return;
    add.mutate(title);
  };

  if (tasks.length === 0 && !canManage) return null;

  return (
    <div className="mt-2">
      {tasks.length > 0 ? (
        <>
          <p className="text-[12px] font-semibold text-muted">
            {done} of {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'} done
          </p>
          <ul className="mt-1 space-y-0.5">
            {tasks.map((task) => {
              const isDone = task.status === 'DONE';
              const late = task.daysOverdue > 0;
              return (
                <li key={task.id} className="flex items-start gap-2">
                  <button
                    type="button"
                    disabled={!canManage || toggle.isPending}
                    onClick={() => toggle.mutate({ task, isDone: !isDone })}
                    aria-label={isDone ? `Reopen ${task.title}` : `Mark ${task.title} done`}
                    aria-pressed={isDone}
                    className={`mt-[3px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border-2 transition-colors ${
                      isDone
                        ? 'border-ok bg-ok text-white'
                        : 'border-field bg-surface text-transparent hover:border-ok'
                    } ${canManage ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <CheckIcon size={11} />
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => setEditing(task)}
                      title={canManage ? 'Edit this task' : undefined}
                      className={`block w-full text-left text-[12px] font-medium ${
                        isDone ? 'text-muted line-through' : ''
                      } ${canManage ? 'hover:underline' : 'cursor-default'}`}
                    >
                      {task.title}
                    </button>
                    {task.owner || task.dueDate || task.status === 'BLOCKED' ? (
                      <p className="text-[12px] font-medium text-muted">
                        {task.status === 'BLOCKED' ? (
                          <span className="font-bold text-bad-ink">Blocked</span>
                        ) : null}
                        {task.status === 'BLOCKED' && (task.owner || task.dueDate) ? ' · ' : ''}
                        {task.owner ? task.owner.name : ''}
                        {task.owner && task.dueDate ? ' · ' : ''}
                        {task.dueDate ? (
                          <span className={late ? 'font-bold text-bad-ink' : ''}>
                            {late
                              ? `${formatDay(task.dueDate)} · ${task.daysOverdue}d late`
                              : formatDay(task.dueDate)}
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>

                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {error ? (
        <p className="mt-1.5 text-[12px] font-semibold text-bad-ink">{error}</p>
      ) : null}

      {canManage ? (
        adding || tasks.length > 0 ? (
          <div className="mt-1.5 flex items-center gap-2">
            <input
              value={draft}
              autoFocus={adding}
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submitDraft();
                }
                if (event.key === 'Escape') {
                  setDraft('');
                  setAdding(false);
                }
              }}
              placeholder="Add a task"
              aria-label={`Add a task under ${milestone.title}`}
              className="input h-9 flex-1 text-[12px]"
            />
            <button
              type="button"
              onClick={submitDraft}
              disabled={draft.trim().length < 2 || add.isPending}
              className="btn-secondary h-9 shrink-0 px-2.5 text-xs"
            >
              {add.isPending ? <Spinner /> : null}
              Add
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="mt-1 rounded-field py-1 text-[12px] font-semibold text-accent hover:underline"
          >
            Add a task
          </button>
        )
      ) : null}

      <TaskSheet
        projectId={projectId}
        milestoneId={milestone.id}
        people={people}
        task={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          onChanged();
        }}
      />
    </div>
  );
}

/** Everything about a task that is not its title. */
function TaskSheet({
  projectId,
  milestoneId,
  people,
  task,
  onClose,
  onSaved,
}: {
  projectId: string;
  milestoneId: string;
  /**
   * The people on this project, not everyone in the company. The list used to
   * be every user, which meant a task could be handed to someone who cannot
   * open the project it belongs to — it then sat in their "Yours to do" with
   * nowhere to go. The server refuses that too; this stops it being offered.
   */
  people: { id: string; name: string }[];
  task: TaskSummary | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<TaskStatus>('PENDING');
  const [ownerId, setOwnerId] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A second tap rather than a dialog on top of a dialog: nesting modals
  // breaks the focus trap, and a task is cheap enough to retype.
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Someone taken off the project since keeps their name here, so opening
  // one of their old tasks does not quietly reassign it.
  const options =
    task?.owner && !people.some((person) => person.id === task.owner!.id)
      ? [...people, { ...task.owner, name: `${task.owner.name} (no longer on this project)` }]
      : people;

  useEffect(() => {
    if (!task) return;
    setError(null);
    setTitle(task.title);
    setDueDate(task.dueDate ? task.dueDate.slice(0, 10) : '');
    setStatus(task.status);
    setOwnerId(task.owner?.id ?? '');
    setConfirmRemove(false);
  }, [task]);

  const save = useMutation({
    mutationFn: () =>
      api<TaskSummary>(`/projects/${projectId}/milestones/${milestoneId}/tasks/${task!.id}`, {
        method: 'PATCH',
        body: {
          title: title.trim(),
          // An empty field clears the date rather than leaving the old one.
          dueDate: dueDate || null,
          status,
          ownerId: ownerId || null,
        },
      }),
    onSuccess: onSaved,
    onError: (cause) => setError(describe(cause)),
  });

  const remove = useMutation({
    mutationFn: () =>
      api<void>(`/projects/${projectId}/milestones/${milestoneId}/tasks/${task!.id}`, {
        method: 'DELETE',
      }),
    onSuccess: onSaved,
    onError: (cause) => {
      setConfirmRemove(false);
      setError(describe(cause));
    },
  });

  return (
    <Sheet
      open={task !== null}
      onClose={onClose}
      title="Edit task"
      description="A task is a piece of work under this milestone. Finishing it does not change the project percentage."
      footer={
        <button
          type="submit"
          form="task-form"
          disabled={save.isPending || title.trim().length < 2}
          className="btn-primary w-full"
        >
          {save.isPending ? <Spinner /> : null}
          {save.isPending ? 'Saving' : 'Save changes'}
        </button>
      }
    >
      <form
        id="task-form"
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
          <label htmlFor="task-title" className="label">
            Title
          </label>
          <input
            id="task-title"
            required
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setError(null);
            }}
            className="input mt-1.5"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="task-due" className="label">
              Due date
            </label>
            <input
              id="task-due"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className="input mt-1.5"
            />
            <p className="mt-1 text-[12px] font-medium text-muted">
              Optional. Leave it empty for work that simply happens before the milestone.
            </p>
          </div>

          <div>
            <label htmlFor="task-status" className="label">
              Status
            </label>
            <select
              id="task-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as TaskStatus)}
              className="input mt-1.5"
            >
              {TASK_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {TASK_STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="task-owner" className="label">
            Who has it
          </label>
          <select
            id="task-owner"
            value={ownerId}
            onChange={(event) => setOwnerId(event.target.value)}
            className="input mt-1.5"
          >
            <option value="">Nobody yet</option>
            {options.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[12px] font-medium text-muted">
            Only people on this project. Add someone to it first to give them work here.
          </p>
        </div>
      </form>

      <div className="mt-6 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => (confirmRemove ? remove.mutate() : setConfirmRemove(true))}
          disabled={remove.isPending}
          aria-label={
            confirmRemove ? `Confirm removing ${task?.title ?? 'this task'}` : undefined
          }
          className={`h-10 rounded-field px-3 text-xs font-semibold ${
            confirmRemove
              ? 'bg-bad text-white'
              : 'text-bad-ink hover:bg-bad-soft'
          }`}
        >
          {remove.isPending ? <Spinner /> : null}
          {confirmRemove ? 'Tap again to remove it' : 'Remove task'}
        </button>
      </div>
    </Sheet>
  );
}
