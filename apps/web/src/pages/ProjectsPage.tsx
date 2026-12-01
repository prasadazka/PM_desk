import type { ProjectSummary, ProjectTagSummary } from '@pm-desk/types';
import { PROJECT_TYPE_LABELS } from '@pm-desk/types';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { Alert } from '../components/Alert';
import { PageHeader } from '../components/AppShell';
import {
  HealthBadge,
  PriorityBadge,
  ProgressBar,
  TagChip,
  formatShortDay,
} from '../components/HealthBadge';
import { Spinner } from '../components/Spinner';
import { PlusIcon, SearchIcon } from '../components/icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';

type Bucket = 'open' | 'closed' | 'archived' | 'all';

export function ProjectsPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');

  const bucket = (params.get('bucket') as Bucket | null) ?? 'open';
  const clientId = params.get('clientId') ?? '';
  const mine = params.get('mine') === 'true';
  const activeTags = useMemo(
    () => (params.get('tagIds') ?? '').split(',').filter(Boolean),
    [params],
  );

  const query = new URLSearchParams();
  query.set('bucket', bucket);
  if (clientId) query.set('clientId', clientId);
  if (mine) query.set('mine', 'true');
  if (activeTags.length) query.set('tagIds', activeTags.join(','));

  const projectsQuery = useQuery({
    queryKey: ['projects', query.toString()],
    queryFn: () => api<ProjectSummary[]>(`/projects?${query.toString()}`),
  });

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: () => api<ProjectTagSummary[]>('/tags'),
  });

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const toggleTag = (id: string) => {
    const next = activeTags.includes(id)
      ? activeTags.filter((t) => t !== id)
      : [...activeTags, id];
    setParam('tagIds', next.length ? next.join(',') : null);
  };

  // Typing filters what has already arrived; at this scale a round trip per
  // keystroke buys nothing.
  const needle = search.trim().toLowerCase();
  const visible = (projectsQuery.data ?? []).filter((project) =>
    !needle
      ? true
      : [project.name, project.code, project.client.name, project.manager.name]
          .join(' ')
          .toLowerCase()
          .includes(needle),
  );

  const counts = {
    delayed: visible.filter((p) => p.health === 'DELAYED').length,
    atRisk: visible.filter((p) => p.health === 'AT_RISK').length,
  };

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle={
          projectsQuery.isSuccess
            ? `${visible.length} shown · ${counts.delayed} delayed · ${counts.atRisk} at risk`
            : undefined
        }
        action={
          can('project.create') ? (
            <Link to="/projects/new" className="btn-primary hidden lg:inline-flex">
              <PlusIcon size={18} />
              New project
            </Link>
          ) : undefined
        }
      />

      <div className="px-4 pt-4 lg:px-6">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={17} />
            </span>
            <label htmlFor="project-search" className="sr-only">
              Search projects
            </label>
            <input
              id="project-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by project, code, client or manager"
              className="input pl-10"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by state">
            {(['open', 'closed', 'all', 'archived'] as Bucket[]).map((option) => (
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
              onClick={() => setParam('mine', mine ? null : 'true')}
              aria-pressed={mine}
              className={`h-tap rounded-field px-3.5 text-xs font-semibold ${
                mine ? 'bg-ink text-white' : 'border border-line bg-surface text-muted'
              }`}
            >
              Mine
            </button>
          </div>
        </div>

        {tagsQuery.data && tagsQuery.data.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tagsQuery.data.map((tag) => {
              const on = activeTags.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  aria-pressed={on}
                  className={`inline-flex h-tap items-center rounded-full px-3.5 text-[11px] font-semibold lowercase ${
                    on
                      ? 'bg-accent text-white'
                      : 'border border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  {tag.name}
                </button>
              );
            })}
            {activeTags.length > 0 ? (
              <button
                type="button"
                onClick={() => setParam('tagIds', null)}
                className="inline-flex h-tap items-center rounded-full px-3.5 text-[11px] font-semibold text-accent hover:underline"
              >
                Clear tags
              </button>
            ) : null}
          </div>
        ) : null}

        {projectsQuery.isPending ? (
          <div className="flex justify-center py-12 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        ) : null}
        {projectsQuery.isError ? (
          <div className="mt-3">
            <Alert tone="error">{describe(projectsQuery.error)}</Alert>
          </div>
        ) : null}
        {bucket === 'archived' ? (
          <p className="mt-3 text-[11px] font-medium text-muted">
            Archived projects, kept so an old code can still be looked up.
          </p>
        ) : null}

        {projectsQuery.isSuccess && visible.length === 0 ? (
          <p className="py-10 text-center text-sm font-medium text-muted">
            {needle || activeTags.length
              ? 'Nothing matches those filters.'
              : bucket === 'archived'
                ? 'Nothing archived.'
                : 'No projects yet.'}
          </p>
        ) : null}

        <div className="mt-4 grid gap-2.5 pb-6 lg:grid-cols-2 2xl:grid-cols-3">
          {visible.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      </div>

      {can('project.create') ? (
        <Link
          to="/projects/new"
          aria-label="Create a project"
          className="fixed bottom-[88px] right-4 z-20 flex h-[52px] w-[52px] items-center
                     justify-center rounded-card bg-accent text-white shadow-fab lg:hidden"
        >
          <PlusIcon size={22} />
        </Link>
      ) : null}
    </>
  );
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const next = project.nextMilestone;

  return (
    <Link to={`/projects/${project.id}`} className="card block p-4 hover:border-field">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-muted">
          {project.code} · {project.client.name}
        </span>
        <HealthBadge health={project.health} />
      </div>

      <h2 className="mt-1.5 break-words text-[15px] font-semibold -tracking-[0.2px] text-ink">
        {project.name}
      </h2>

      <div className="mt-3 flex items-center gap-2.5">
        <ProgressBar value={project.progress} health={project.health} className="flex-1" />
        <span className="tnum text-xs font-bold">{project.progress}%</span>
      </div>
      <p className="mt-1.5 text-[11px] font-medium text-muted">
        {project.milestonesDone} of {project.milestoneCount} milestones
        {project.progressOverride !== null ? ' · progress set by hand' : ''}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-muted">
        {next ? (
          <span className={next.daysOverdue > 0 ? 'font-semibold text-bad-ink' : ''}>
            {next.title} ·{' '}
            {next.daysOverdue > 0
              ? `${next.daysOverdue}d overdue`
              : formatShortDay(next.dueDate)}
          </span>
        ) : (
          <span>No open milestones</span>
        )}
        {project.openTicketCount > 0 ? (
          <span>
            {project.openTicketCount} ticket{project.openTicketCount === 1 ? '' : 's'}
          </span>
        ) : null}
        {project.slipDays > 0 ? (
          <span className="font-semibold text-warn-ink">+{project.slipDays}d slip</span>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          <PriorityBadge priority={project.priority} />
          <span className="font-semibold text-ink">{initials(project.manager.name)}</span>
        </span>
      </div>

      {project.tags.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-hairline pt-3">
          {project.tags.slice(0, 5).map((tag) => (
            <TagChip key={tag.id} name={tag.name} group={tag.group} />
          ))}
          <span className="ml-auto text-[10px] font-semibold uppercase tracking-[0.4px] text-muted">
            {PROJECT_TYPE_LABELS[project.type]}
          </span>
        </div>
      ) : null}
    </Link>
  );
}

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function describe(cause: unknown): string {
  if (cause instanceof ApiError) return cause.messages.join(' ');
  return 'Could not reach the server. Try again.';
}
