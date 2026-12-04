import type {
  BillingModel,
  ProjectSummary as ProjectSummaryType,
  MilestoneSummary,
  Priority,
  ProjectDetail,
  ProjectMemberRole,
  ProjectStatus,
  ProjectSummary,
  ProjectType,
  TagGroup,
  TaskSummary,
} from '@pm-desk/types';
import type { Prisma } from '@prisma/client';

import {
  daysOverdue,
  deriveHealth,
  deriveProgress,
  isBillingModel,
  isMilestoneStatus,
  isPriority,
  isProjectMemberRole,
  isProjectStatus,
  isProjectType,
  isTagGroup,
  isTaskStatus,
  isTicketOpen,
  isTicketStatus,
} from '@pm-desk/types';

/**
 * What a milestone needs to come back whole: its owner and its tasks.
 * Shared so a write path cannot return a milestone with its tasks missing.
 */
export const milestoneShape = {
  include: {
    owner: { select: { id: true, name: true } },
    tasks: {
      include: { owner: { select: { id: true, name: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    },
  },
} satisfies Prisma.MilestoneDefaultArgs;

/** Everything the summary and detail mappers below need, selected once. */
export const projectShape = {
  include: {
    client: { select: { id: true, name: true } },
    manager: { select: { id: true, name: true } },
    team: { select: { id: true, name: true } },
    tags: { include: { tag: true } },
    milestones: {
      ...milestoneShape,
      orderBy: [{ dueDate: 'asc' }, { sortOrder: 'asc' }],
    },
    invoices: {
      where: { deletedAt: null, status: 'RAISED' },
      select: { amountMinor: true, taxMinor: true },
    },
    // One selection feeds two numbers: how many are open, and how much
    // billable time falls inside the current maintenance period.
    tickets: {
      where: { deletedAt: null },
      select: {
        id: true,
        status: true,
        billable: true,
        minutesSpent: true,
        reportedAt: true,
      },
    },
    contracts: {
      where: { deletedAt: null },
      select: {
        id: true,
        label: true,
        periodStart: true,
        periodEnd: true,
        bundledMinutes: true,
      },
    },
    members: {
      where: { user: { deletedAt: null } },
      include: {
        user: {
          select: { id: true, name: true, email: true, designation: true },
        },
      },
    },
  },
  // See the note in clients.service.ts: `satisfies` keeps the orderBy arrays
  // mutable, which Prisma's generated types insist on.
} satisfies Prisma.ProjectDefaultArgs;

type MilestoneRow = {
  id: string;
  projectId: string;
  title: string;
  deliverable: string | null;
  dueDate: Date;
  status: string;
  completedAt: Date | null;
  sortOrder: number;
  owner: { id: string; name: string } | null;
  tasks: TaskRow[];
};

export type TaskRow = {
  id: string;
  milestoneId: string;
  title: string;
  status: string;
  dueDate: Date | null;
  completedAt: Date | null;
  sortOrder: number;
  owner: { id: string; name: string } | null;
};

type ProjectRow = {
  id: string;
  code: string;
  name: string;
  deletedAt: Date | null;
  description: string | null;
  client: { id: string; name: string };
  manager: { id: string; name: string };
  team: { id: string; name: string } | null;
  type: string;
  status: string;
  priority: string;
  startDate: Date;
  plannedEndDate: Date;
  revisedEndDate: Date | null;
  actualEndDate: Date | null;
  progressOverride: number | null;
  budgetAllocatedMinor: number | null;
  currency: string;
  billingModel: string;
  createdAt: Date;
  milestones: MilestoneRow[];
  tickets: {
    id: string;
    status: string;
    billable: boolean;
    minutesSpent: number;
    reportedAt: Date;
  }[];
  invoices: { amountMinor: number; taxMinor: number }[];
  contracts: {
    id: string;
    label: string;
    periodStart: Date;
    periodEnd: Date;
    bundledMinutes: number;
  }[];
  tags: { tag: { id: string; name: string; group: string; color: string | null } }[];
  members: {
    role: string;
    user: { id: string; name: string; email: string; designation: string | null };
  }[];
};

// Anything unrecognised falls back to the safest value rather than being
// trusted — these are plain strings in SQLite, not enums.
const asType = (v: string): ProjectType => (isProjectType(v) ? v : 'NEW_BUILD');
const asStatus = (v: string): ProjectStatus => (isProjectStatus(v) ? v : 'PLANNING');
const asPriority = (v: string): Priority => (isPriority(v) ? v : 'P3');
const asBilling = (v: string): BillingModel => (isBillingModel(v) ? v : 'FIXED');
const asGroup = (v: string): TagGroup => (isTagGroup(v) ? v : 'OTHER');
const asMemberRole = (v: string): ProjectMemberRole =>
  isProjectMemberRole(v) ? v : 'MEMBER';
const safeTicketStatus = (v: string) => (isTicketStatus(v) ? v : 'NEW');

export function toTask(row: TaskRow, projectId: string, now = new Date()): TaskSummary {
  const status = isTaskStatus(row.status) ? row.status : 'PENDING';
  return {
    id: row.id,
    milestoneId: row.milestoneId,
    projectId,
    title: row.title,
    status,
    dueDate: row.dueDate?.toISOString() ?? null,
    owner: row.owner,
    completedAt: row.completedAt?.toISOString() ?? null,
    sortOrder: row.sortOrder,
    // Undated work is never late. It is waiting on the milestone's own date,
    // which is the one being tracked.
    daysOverdue:
      status === 'DONE' || !row.dueDate ? 0 : daysOverdue(row.dueDate, now),
  };
}

export function toMilestone(row: MilestoneRow, now = new Date()): MilestoneSummary {
  const status = isMilestoneStatus(row.status) ? row.status : 'PENDING';
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    deliverable: row.deliverable,
    dueDate: row.dueDate.toISOString(),
    status,
    owner: row.owner,
    completedAt: row.completedAt?.toISOString() ?? null,
    sortOrder: row.sortOrder,
    daysOverdue: status === 'DONE' ? 0 : daysOverdue(row.dueDate, now),
    tasks: (row.tasks ?? []).map((t) => toTask(t, row.projectId, now)),
  };
}

export function toProjectSummary(row: ProjectRow, now = new Date()): ProjectSummary {
  const milestones = row.milestones.map((m) => toMilestone(m, now));
  const status = asStatus(row.status);

  const health = deriveHealth(
    {
      status,
      plannedEndDate: row.plannedEndDate,
      revisedEndDate: row.revisedEndDate,
      milestones: row.milestones.map((m) => ({
        dueDate: m.dueDate,
        status: isMilestoneStatus(m.status) ? m.status : 'PENDING',
      })),
    },
    now,
  );

  const open = milestones.filter((m) => m.status !== 'DONE');
  const next = open[0] ?? null;

  const day = 24 * 60 * 60 * 1000;
  const slipDays = row.revisedEndDate
    ? Math.max(
        0,
        Math.round((row.revisedEndDate.getTime() - row.plannedEndDate.getTime()) / day),
      )
    : 0;

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    isArchived: row.deletedAt !== null,
    description: row.description,
    client: row.client,
    manager: row.manager,
    team: row.team,
    type: asType(row.type),
    status,
    priority: asPriority(row.priority),
    health,
    startDate: row.startDate.toISOString(),
    plannedEndDate: row.plannedEndDate.toISOString(),
    revisedEndDate: row.revisedEndDate?.toISOString() ?? null,
    actualEndDate: row.actualEndDate?.toISOString() ?? null,
    slipDays,
    progress: deriveProgress(
      row.milestones.map((m) => ({
        status: isMilestoneStatus(m.status) ? m.status : 'PENDING',
      })),
      row.progressOverride,
    ),
    progressOverride: row.progressOverride,
    milestoneCount: milestones.length,
    milestonesDone: milestones.filter((m) => m.status === 'DONE').length,
    openTicketCount: row.tickets.filter((t) => isTicketOpen(safeTicketStatus(t.status)))
      .length,
    maintenance: maintenanceFor(row, now),
    liveContractCount: row.contracts.filter((c) => c.periodEnd >= now).length,
    outstandingInvoiceMinor: row.invoices.reduce(
      (total, i) => total + i.amountMinor + i.taxMinor,
      0,
    ),
    nextMilestone: next
      ? {
          id: next.id,
          title: next.title,
          dueDate: next.dueDate,
          daysOverdue: next.daysOverdue,
        }
      : null,
    budgetAllocatedMinor: row.budgetAllocatedMinor,
    currency: row.currency,
    billingModel: asBilling(row.billingModel),
    tags: row.tags.map(({ tag }) => ({
      id: tag.id,
      name: tag.name,
      group: asGroup(tag.group),
      color: tag.color,
    })),
    memberCount: row.members.length,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Hours on the period covering today, for anyone who can see the project.
 * No rates and no money: delivery staff need to know when they are working
 * past the bundle, not what the overage is worth.
 */
function maintenanceFor(row: ProjectRow, now: Date): ProjectSummaryType['maintenance'] {
  const current = row.contracts.find((c) => c.periodStart <= now && c.periodEnd >= now);
  if (!current) return null;

  const consumedMinutes = row.tickets
    .filter(
      (t) =>
        t.billable &&
        t.reportedAt >= current.periodStart &&
        t.reportedAt <= current.periodEnd,
    )
    .reduce((total, t) => total + t.minutesSpent, 0);

  return {
    contractId: current.id,
    label: current.label,
    periodEnd: current.periodEnd.toISOString(),
    bundledMinutes: current.bundledMinutes,
    consumedMinutes,
    remainingMinutes: Math.max(0, current.bundledMinutes - consumedMinutes),
    isOverBundle: current.bundledMinutes > 0 && consumedMinutes > current.bundledMinutes,
  };
}

export function toProjectDetail(row: ProjectRow, now = new Date()): ProjectDetail {
  return {
    ...toProjectSummary(row, now),
    members: row.members
      .map((member) => ({
        id: member.user.id,
        name: member.user.name,
        email: member.user.email,
        designation: member.user.designation,
        role: asMemberRole(member.role),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    milestones: row.milestones.map((m) => toMilestone(m, now)),
  };
}
