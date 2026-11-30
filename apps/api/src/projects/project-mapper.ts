import type {
  BillingModel,
  MilestoneSummary,
  Priority,
  ProjectDetail,
  ProjectMemberRole,
  ProjectStatus,
  ProjectSummary,
  ProjectType,
  TagGroup,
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
} from '@pm-desk/types';

/** Everything the summary and detail mappers below need, selected once. */
export const projectShape = {
  include: {
    client: { select: { id: true, name: true } },
    manager: { select: { id: true, name: true } },
    team: { select: { id: true, name: true } },
    tags: { include: { tag: true } },
    milestones: {
      include: { owner: { select: { id: true, name: true } } },
      orderBy: [{ dueDate: 'asc' }, { sortOrder: 'asc' }],
    },
    tickets: {
      where: { deletedAt: null, status: { notIn: ['RESOLVED', 'CLOSED'] } },
      select: { id: true },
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
};

type ProjectRow = {
  id: string;
  code: string;
  name: string;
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
  tickets: { id: string }[];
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
    openTicketCount: row.tickets.length,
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
