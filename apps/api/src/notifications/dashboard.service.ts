import { Injectable } from '@nestjs/common';
import type {
  AgeBucketKey,
  DashboardCheckRow,
  DashboardContractRow,
  DashboardInvoiceRow,
  DashboardMilestoneRow,
  DashboardProjectRow,
  DashboardSummary,
  DashboardTaskRow,
  DashboardTicketRow,
  ProjectHealth,
} from '@pm-desk/types';
import {
  CONTRACT_EXPIRY_WINDOW_DAYS,
  DASHBOARD_LIST_LIMIT,
  MILESTONE_SOON_DAYS,
  PROJECT_HEALTHS,
  ageBucketFor,
  deriveHealth,
  deriveProgress,
  isMilestoneStatus,
  isProjectStatus,
} from '@pm-desk/types';
import type { Prisma } from '@prisma/client';

import { BudgetService } from '../budget/budget.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 24 * 60 * 60 * 1000;

/** Worst first. A dashboard that leads with what is fine is wasting the space. */
const HEALTH_ORDER: Record<ProjectHealth, number> = {
  DELAYED: 0,
  AT_RISK: 1,
  ON_HOLD: 2,
  ON_TRACK: 3,
  CLOSED: 4,
};

/**
 * The one rollup behind the dashboard.
 *
 * Everything is derived at read time from the same facts the rest of the app
 * derives from — no stored totals to drift, and no nightly job this page
 * depends on. The sweep writes notifications; this reads the world as it is.
 *
 * Each section is scoped by capability and returns `null` when the caller may
 * not see it, so the client renders what it is handed rather than deciding
 * for itself what to hide.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly budget: BudgetService,
  ) {}

  async summary(actor: RequestUser, now = new Date()): Promise<DashboardSummary> {
    const portfolio = actor.capabilities.includes('project.read.all');
    const scope = portfolio ? 'portfolio' : 'own';

    const projects = await this.prisma.project.findMany({
      where: { deletedAt: null, ...this.visible(actor) },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        plannedEndDate: true,
        revisedEndDate: true,
        progressOverride: true,
        milestones: {
          select: { id: true, title: true, dueDate: true, status: true, ownerId: true },
        },
      },
    });

    const projectIds = projects.map((p) => p.id);
    const owners = await this.names(
      projects.flatMap((p) => p.milestones.map((m) => m.ownerId)),
    );

    // --- delivery ---------------------------------------------------------
    const byHealth = Object.fromEntries(
      PROJECT_HEALTHS.map((health) => [health, 0]),
    ) as Record<ProjectHealth, number>;

    const rows: DashboardProjectRow[] = [];
    const overdue: DashboardMilestoneRow[] = [];
    const soon: DashboardMilestoneRow[] = [];
    const soonCutoff = new Date(startOfDay(now).getTime() + MILESTONE_SOON_DAYS * DAY);

    const openTickets = await this.prisma.ticket.groupBy({
      by: ['projectId'],
      where: {
        deletedAt: null,
        status: { notIn: ['RESOLVED', 'CLOSED'] },
        projectId: { in: projectIds },
      },
      _count: { _all: true },
    });
    const ticketsPerProject = new Map(
      openTickets.map((row) => [row.projectId, row._count._all]),
    );

    for (const project of projects) {
      const status = isProjectStatus(project.status) ? project.status : 'ACTIVE';
      const health = deriveHealth(
        {
          status,
          plannedEndDate: project.plannedEndDate,
          revisedEndDate: project.revisedEndDate,
          milestones: project.milestones.map((m) => ({
            dueDate: m.dueDate,
            status: isMilestoneStatus(m.status) ? m.status : 'PENDING',
          })),
        },
        now,
      );
      byHealth[health] += 1;

      rows.push({
        id: project.id,
        code: project.code,
        name: project.name,
        health,
        progress: deriveProgress(
          project.milestones.map((m) => ({
            status: isMilestoneStatus(m.status) ? m.status : 'PENDING',
          })),
          project.progressOverride,
        ),
        slipDays: project.revisedEndDate
          ? Math.max(
              0,
              Math.round(
                (project.revisedEndDate.getTime() - project.plannedEndDate.getTime()) / DAY,
              ),
            )
          : 0,
        plannedEndDate: project.plannedEndDate.toISOString(),
        openTicketCount: ticketsPerProject.get(project.id) ?? 0,
      });

      for (const milestone of project.milestones) {
        if (milestone.status === 'DONE') continue;

        const row: DashboardMilestoneRow = {
          id: milestone.id,
          title: milestone.title,
          project: { id: project.id, code: project.code },
          dueDate: milestone.dueDate.toISOString(),
          daysOverdue: daysBetween(milestone.dueDate, now),
          owner: milestone.ownerId
            ? { id: milestone.ownerId, name: owners.get(milestone.ownerId) ?? 'Someone since removed' }
            : null,
        };

        if (milestone.dueDate < startOfDay(now)) overdue.push(row);
        else if (milestone.dueDate <= soonCutoff) soon.push(row);
      }
    }

    overdue.sort((a, b) => b.daysOverdue - a.daysOverdue);
    soon.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const attention = rows
      .filter((row) => row.health !== 'CLOSED')
      .sort(
        (a, b) =>
          HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health] ||
          b.slipDays - a.slipDays ||
          a.plannedEndDate.localeCompare(b.plannedEndDate),
      );

    // --- tickets ----------------------------------------------------------
    const tickets = await this.prisma.ticket.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ['RESOLVED', 'CLOSED'] },
        projectId: { in: projectIds },
      },
      select: {
        id: true,
        sequence: true,
        title: true,
        reportedAt: true,
        assigneeId: true,
        project: { select: { id: true, code: true } },
      },
    });

    const assignees = await this.names(tickets.map((t) => t.assigneeId));
    const byBucket = { fresh: 0, aging: 0, stale: 0 } satisfies Record<AgeBucketKey, number>;

    const ticketRows: DashboardTicketRow[] = tickets.map((ticket) => {
      const ageDays = Math.max(
        0,
        Math.floor((now.getTime() - ticket.reportedAt.getTime()) / DAY),
      );
      const bucket = ageBucketFor(ageDays);
      byBucket[bucket] += 1;

      return {
        id: ticket.id,
        number: `${ticket.project.code}-T${String(ticket.sequence).padStart(3, '0')}`,
        title: ticket.title,
        project: ticket.project,
        ageDays,
        ageBucket: bucket,
        assignee: ticket.assigneeId
          ? {
              id: ticket.assigneeId,
              name: assignees.get(ticket.assigneeId) ?? 'Someone since removed',
            }
          : null,
      };
    });

    ticketRows.sort((a, b) => b.ageDays - a.ageDays);

    const myTasks = await this.myTasks(actor, projectIds, now);

    return {
      scope,
      generatedAt: now.toISOString(),
      delivery: {
        activeProjects: rows.filter((row) => row.health !== 'CLOSED').length,
        byHealth,
        attention: attention.slice(0, DASHBOARD_LIST_LIMIT),
        milestonesOverdue: overdue.slice(0, DASHBOARD_LIST_LIMIT),
        milestonesDueSoon: soon.slice(0, DASHBOARD_LIST_LIMIT),
      },
      tasks: myTasks,
      tickets: {
        open: ticketRows.length,
        byBucket,
        mine: ticketRows.filter((row) => row.assignee?.id === actor.id).length,
        oldest: ticketRows.slice(0, DASHBOARD_LIST_LIMIT),
      },
      maintenance: actor.capabilities.includes('amc.read')
        ? await this.maintenance(projectIds, now)
        : null,
      money: actor.capabilities.includes('budget.view')
        ? await this.money(projectIds, actor, now)
        : null,
    };
  }

  // --- the restricted sections --------------------------------------------

  private async maintenance(
    projectIds: string[],
    now: Date,
  ): Promise<NonNullable<DashboardSummary['maintenance']>> {
    const soonCutoff = new Date(startOfDay(now).getTime() + MILESTONE_SOON_DAYS * DAY);
    const horizon = new Date(
      startOfDay(now).getTime() + CONTRACT_EXPIRY_WINDOW_DAYS * DAY,
    );

    const checks = await this.prisma.maintenanceCheck.findMany({
      where: {
        deletedAt: null,
        projectId: { in: projectIds },
        dueAt: { lte: soonCutoff },
      },
      select: {
        id: true,
        label: true,
        dueAt: true,
        project: { select: { id: true, code: true } },
      },
    });

    const checkRows: DashboardCheckRow[] = checks.map((check) => ({
      id: check.id,
      label: check.label,
      project: check.project,
      dueAt: check.dueAt.toISOString(),
      daysOverdue: daysBetween(check.dueAt, now),
      isOverdue: check.dueAt < startOfDay(now),
    }));

    const contracts = await this.prisma.maintenanceContract.findMany({
      where: {
        deletedAt: null,
        projectId: { in: projectIds },
        periodEnd: { gte: startOfDay(now), lte: horizon },
      },
      select: {
        id: true,
        label: true,
        periodEnd: true,
        projectId: true,
        project: { select: { id: true, code: true } },
      },
    });

    /** One starting after this one ends means it has been renewed. */
    const successors = await this.prisma.maintenanceContract.findMany({
      where: { deletedAt: null, projectId: { in: contracts.map((c) => c.projectId) } },
      select: { projectId: true, periodStart: true },
    });

    return {
      checksOverdue: checkRows
        .filter((row) => row.isOverdue)
        .sort((a, b) => b.daysOverdue - a.daysOverdue)
        .slice(0, DASHBOARD_LIST_LIMIT),
      checksDueSoon: checkRows
        .filter((row) => !row.isOverdue)
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
        .slice(0, DASHBOARD_LIST_LIMIT),
      contractsExpiring: contracts
        .map(
          (contract): DashboardContractRow => ({
            id: contract.id,
            label: contract.label,
            project: contract.project,
            periodEnd: contract.periodEnd.toISOString(),
            daysLeft: daysBetween(now, contract.periodEnd),
            hasSuccessor: successors.some(
              (other) =>
                other.projectId === contract.projectId &&
                other.periodStart > contract.periodEnd,
            ),
          }),
        )
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, DASHBOARD_LIST_LIMIT),
    };
  }

  private async money(
    projectIds: string[],
    actor: RequestUser,
    now: Date,
  ): Promise<NonNullable<DashboardSummary['money']>> {
    const invoices = await this.prisma.invoice.findMany({
      where: { deletedAt: null, projectId: { in: projectIds } },
      select: {
        id: true,
        number: true,
        status: true,
        amountMinor: true,
        taxMinor: true,
        currency: true,
        dueOn: true,
        paidOn: true,
        // Via the project, which is what carries the client.
        project: { select: { id: true, code: true, client: { select: { name: true } } } },
      },
    });

    const total = (i: { amountMinor: number; taxMinor: number }) => i.amountMinor + i.taxMinor;
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    /**
     * Asked of the budget rollup rather than worked out here. The figure has
     * been wrong twice already — once subtracting every invoice on the
     * project, once counting tax as if it had paid for the work — and a
     * second copy of the rule is how that happens a third time.
     */
    const budgets = await this.budget.summaries(undefined, actor);
    const unbilledOverageMinor = budgets.reduce(
      (sum, row) => sum + row.unbilledOverageMinor,
      0,
    );

    const raised = invoices.filter((i) => i.status === 'RAISED');
    const overdueRows: DashboardInvoiceRow[] = raised
      .filter((i) => i.dueOn !== null && i.dueOn < startOfDay(now))
      .map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        client: invoice.project.client.name,
        project: { id: invoice.project.id, code: invoice.project.code },
        totalMinor: total(invoice),
        currency: invoice.currency,
        dueOn: invoice.dueOn?.toISOString() ?? null,
        daysOverdue: daysBetween(invoice.dueOn!, now),
      }))
      .sort((a, b) => b.daysOverdue - a.daysOverdue);

    return {
      // Raised and unpaid is what is actually owed. A draft has not been sent,
      // so it is counted separately rather than folded in.
      outstandingMinor: raised.reduce((sum, i) => sum + total(i), 0),
      overdueMinor: overdueRows.reduce((sum, i) => sum + i.totalMinor, 0),
      draftedMinor: invoices
        .filter((i) => i.status === 'DRAFT')
        .reduce((sum, i) => sum + total(i), 0),
      receivedThisMonthMinor: invoices
        .filter((i) => i.status === 'PAID' && i.paidOn !== null && i.paidOn >= monthStart)
        .reduce((sum, i) => sum + total(i), 0),
      unbilledOverageMinor,
      currency: invoices[0]?.currency ?? 'INR',
      overdueInvoices: overdueRows.slice(0, DASHBOARD_LIST_LIMIT),
    };
  }

  // --- internals -----------------------------------------------------------

  /** The same scoping the rest of the app uses: the whole portfolio, or mine. */
  /**
   * Open tasks belonging to the person asking.
   *
   * Scoped to the projects already loaded for them, so a task on a project
   * they cannot see cannot appear here even if someone assigned it to them.
   * Dated work comes first and in date order; undated work follows, because a
   * task with no date is not late and should not push a dated one down.
   */
  private async myTasks(
    actor: RequestUser,
    projectIds: string[],
    now: Date,
  ): Promise<{ open: number; mine: DashboardTaskRow[] }> {
    if (projectIds.length === 0) return { open: 0, mine: [] };

    const tasks = await this.prisma.task.findMany({
      where: {
        ownerId: actor.id,
        status: { not: 'DONE' },
        milestone: { projectId: { in: projectIds } },
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        milestone: {
          select: {
            id: true,
            title: true,
            project: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    const rows: DashboardTaskRow[] = tasks.map((task) => ({
      id: task.id,
      title: task.title,
      project: task.milestone.project,
      milestone: { id: task.milestone.id, title: task.milestone.title },
      dueDate: task.dueDate?.toISOString() ?? null,
      daysOverdue: task.dueDate ? Math.max(0, daysBetween(task.dueDate, now)) : 0,
    }));

    rows.sort((a, b) => {
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return a.title.localeCompare(b.title);
    });

    return { open: rows.length, mine: rows.slice(0, DASHBOARD_LIST_LIMIT) };
  }

  private visible(actor: RequestUser): Prisma.ProjectWhereInput {
    if (actor.capabilities.includes('project.read.all')) return {};
    return {
      OR: [{ managerId: actor.id }, { members: { some: { userId: actor.id } } }],
    };
  }

  private async names(ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    if (wanted.length === 0) return new Map();

    const people = await this.prisma.user.findMany({
      where: { id: { in: wanted } },
      select: { id: true, name: true },
    });
    return new Map(people.map((person) => [person.id, person.name]));
  }
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Whole days, counted by calendar day rather than by elapsed hours. */
function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY);
}
