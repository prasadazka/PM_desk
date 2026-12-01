import { Injectable, Logger } from '@nestjs/common';
import type { NotificationKind, Role } from '@pm-desk/types';
import {
  CONTRACT_EXPIRY_WINDOW_DAYS,
  NOTIFICATION_KINDS,
  capabilitiesFor,
  isRole,
} from '@pm-desk/types';

import { PrismaService } from '../prisma/prisma.service';

/** One notice, before it is split across the people who should see it. */
interface Notice {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href: string;
  entity: string;
  entityId: string;
  dedupeKey: string;
}

export interface SweepResult {
  raised: number;
  cleared: number;
  /** How many notices the facts currently justify, read or not. */
  standing: number;
  ranAt: string;
}

/** A ticket this old has sat too long — the top age bucket. */
const TICKET_STALE_DAYS = 8;

/** A check within this many days is worth mentioning before it is late. */
const CHECK_SOON_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;

/**
 * Works out who should be told what, and makes the notification table match.
 *
 * Every notice here is about time passing rather than somebody pressing a
 * button, so it is computed from the current state rather than recorded as
 * things happen. That makes the sweep safe to run as often as you like: it
 * raises what is missing, clears what no longer applies, and leaves the rest
 * — including whether it has been read — alone.
 */
@Injectable()
export class SweepService {
  private readonly logger = new Logger(SweepService.name);

  constructor(private readonly prisma: PrismaService) {}

  async run(now = new Date()): Promise<SweepResult> {
    // Loaded once, up front: who is active and what each of them may see.
    // Working it out lazily made the result depend on which section happened
    // to run first.
    await this.loadRoster();

    const notices = [
      ...(await this.overdueMilestones(now)),
      ...(await this.agingTickets(now)),
      ...(await this.maintenanceChecks(now)),
      ...(await this.overdueInvoices(now)),
      ...(await this.expiringContracts(now)),
    ];

    const wanted = new Map(notices.map((n) => [`${n.userId}\u0000${n.dedupeKey}`, n]));

    const existing = await this.prisma.notification.findMany({
      where: { kind: { in: [...NOTIFICATION_KINDS] } },
      select: { id: true, userId: true, dedupeKey: true },
    });

    const have = new Set(existing.map((row) => `${row.userId}\u0000${row.dedupeKey}`));
    const stale = existing.filter(
      (row) => !wanted.has(`${row.userId}\u0000${row.dedupeKey}`),
    );
    const missing = [...wanted.entries()]
      .filter(([key]) => !have.has(key))
      .map(([, notice]) => notice);

    /**
     * Cleared rather than kept: a milestone that has been finished, or an
     * invoice that has been paid, is not news any more. Leaving it behind
     * would make the bell a list of things that used to be wrong.
     *
     * `createMany` has no `skipDuplicates` on SQLite, which is why the
     * difference is worked out here rather than left to the database.
     */
    await this.prisma.$transaction(async (tx) => {
      if (stale.length > 0) {
        await tx.notification.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
      }
      if (missing.length > 0) {
        await tx.notification.createMany({ data: missing });
      }
    });

    const result: SweepResult = {
      raised: missing.length,
      cleared: stale.length,
      standing: wanted.size,
      ranAt: now.toISOString(),
    };

    this.logger.log(
      `sweep: ${result.raised} raised, ${result.cleared} cleared, ${result.standing} standing`,
    );
    return result;
  }

  // --- what gets noticed ---------------------------------------------------

  /**
   * Overdue milestones, told to whoever owns them and whoever runs the
   * project. An archived project is nobody's job any more, so it is left out
   * here and everywhere below.
   */
  private async overdueMilestones(now: Date): Promise<Notice[]> {
    const milestones = await this.prisma.milestone.findMany({
      where: {
        dueDate: { lt: startOfDay(now) },
        status: { not: 'DONE' },
        project: { deletedAt: null },
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        ownerId: true,
        project: { select: { id: true, code: true, name: true, managerId: true } },
      },
    });

    return milestones.flatMap((milestone) => {
      const late = daysBetween(milestone.dueDate, now);
      return this.to(
        [milestone.ownerId, milestone.project.managerId],
        {
          kind: 'MILESTONE_OVERDUE',
          title: `${milestone.title} is ${late} ${plural(late, 'day')} overdue`,
          body: `${milestone.project.code} · ${milestone.project.name} — was due ${onDay(milestone.dueDate)}.`,
          href: `/projects/${milestone.project.id}`,
          entity: 'Milestone',
          entityId: milestone.id,
        },
      );
    });
  }

  /** Open tickets in the oldest age bucket, told to the assignee and manager. */
  private async agingTickets(now: Date): Promise<Notice[]> {
    const cutoff = new Date(now.getTime() - TICKET_STALE_DAYS * DAY);

    const tickets = await this.prisma.ticket.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ['RESOLVED', 'CLOSED'] },
        reportedAt: { lte: cutoff },
        project: { deletedAt: null },
      },
      select: {
        id: true,
        sequence: true,
        title: true,
        reportedAt: true,
        assigneeId: true,
        project: { select: { id: true, code: true, name: true, managerId: true } },
      },
    });

    return tickets.flatMap((ticket) => {
      const age = daysBetween(ticket.reportedAt, now);
      const number = `${ticket.project.code}-T${String(ticket.sequence).padStart(3, '0')}`;
      return this.to([ticket.assigneeId, ticket.project.managerId], {
        kind: 'TICKET_AGING',
        title: `${number} has been open ${age} ${plural(age, 'day')}`,
        body: `${ticket.title} — ${ticket.project.name}.`,
        href: `/tickets?ticket=${ticket.id}`,
        entity: 'Ticket',
        entityId: ticket.id,
      });
    });
  }

  /**
   * Maintenance checks, told to the project manager — a check has no assignee
   * of its own, so responsibility sits with whoever runs the project.
   */
  private async maintenanceChecks(now: Date): Promise<Notice[]> {
    const soon = new Date(startOfDay(now).getTime() + CHECK_SOON_DAYS * DAY);

    const checks = await this.prisma.maintenanceCheck.findMany({
      where: {
        deletedAt: null,
        dueAt: { lte: soon },
        project: { deletedAt: null },
      },
      select: {
        id: true,
        label: true,
        dueAt: true,
        project: { select: { id: true, code: true, name: true, managerId: true } },
      },
    });

    return checks.flatMap((check) => {
      const late = daysBetween(check.dueAt, now);
      const overdue = late > 0;
      return this.to([check.project.managerId], {
        kind: overdue ? 'CHECK_OVERDUE' : 'CHECK_DUE',
        title: overdue
          ? `${check.label} is ${late} ${plural(late, 'day')} overdue`
          : `${check.label} is due ${dueWording(check.dueAt, now)}`,
        body: `${check.project.code} · ${check.project.name} — due ${onDay(check.dueAt)}.`,
        href: `/maintenance`,
        entity: 'MaintenanceCheck',
        entityId: check.id,
      });
    });
  }

  /** Overdue invoices. Money, so only people who may see money are told. */
  private async overdueInvoices(now: Date): Promise<Notice[]> {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        deletedAt: null,
        status: 'RAISED',
        dueOn: { lt: startOfDay(now) },
        project: { deletedAt: null },
      },
      select: {
        id: true,
        number: true,
        dueOn: true,
        amountMinor: true,
        taxMinor: true,
        currency: true,
        // The client is reached through the project: an invoice belongs to
        // the project, and the project is who the client is.
        project: {
          select: {
            id: true,
            code: true,
            name: true,
            managerId: true,
            client: { select: { name: true } },
          },
        },
      },
    });

    if (invoices.length === 0) return [];
    const finance = this.moneyPeople();

    return invoices.flatMap((invoice) => {
      const late = daysBetween(invoice.dueOn!, now);
      return this.to(
        [invoice.project.managerId, ...finance],
        {
          kind: 'INVOICE_OVERDUE',
          title: `${invoice.number} is ${late} ${plural(late, 'day')} overdue`,
          body:
            `${formatMoney(invoice.amountMinor + invoice.taxMinor, invoice.currency)} ` +
            `from ${invoice.project.client.name} — ${invoice.project.code}, was due ${onDay(invoice.dueOn!)}.`,
          href: `/budget?bucket=open`,
          entity: 'Invoice',
          entityId: invoice.id,
        },
        'budget.view',
      );
    });
  }

  /**
   * Contracts ending within the window and not already renewed. Commercial,
   * so it follows the same money rule as invoices.
   */
  private async expiringContracts(now: Date): Promise<Notice[]> {
    const horizon = new Date(startOfDay(now).getTime() + CONTRACT_EXPIRY_WINDOW_DAYS * DAY);

    const contracts = await this.prisma.maintenanceContract.findMany({
      where: {
        deletedAt: null,
        periodEnd: { gte: startOfDay(now), lte: horizon },
        project: { deletedAt: null },
      },
      select: {
        id: true,
        label: true,
        periodEnd: true,
        projectId: true,
        project: { select: { id: true, code: true, name: true, managerId: true } },
      },
    });

    if (contracts.length === 0) return [];
    const finance = this.moneyPeople();

    /**
     * A contract whose project already has one starting where this one ends
     * has been renewed, so there is nothing to chase.
     */
    const successors = await this.prisma.maintenanceContract.findMany({
      where: {
        deletedAt: null,
        projectId: { in: contracts.map((c) => c.projectId) },
      },
      select: { projectId: true, periodStart: true },
    });

    return contracts.flatMap((contract) => {
      const renewed = successors.some(
        (other) =>
          other.projectId === contract.projectId &&
          other.periodStart > contract.periodEnd,
      );
      if (renewed) return [];

      const left = daysBetween(now, contract.periodEnd);
      return this.to(
        [contract.project.managerId, ...finance],
        {
          kind: 'CONTRACT_EXPIRING',
          title: `${contract.label} ends in ${left} ${plural(left, 'day')}`,
          body: `${contract.project.code} · ${contract.project.name} — ends ${onDay(contract.periodEnd)}, with nothing after it.`,
          href: `/maintenance`,
          entity: 'MaintenanceContract',
          entityId: contract.id,
        },
        'budget.view',
      );
    });
  }

  // --- internals -----------------------------------------------------------

  /**
   * Turns one notice into a row per person who should see it, dropping
   * absent and duplicate recipients, anyone deactivated, and — when the
   * notice is about money — anyone not allowed to see it.
   */
  private to(
    recipients: (string | null)[],
    notice: Omit<Notice, 'userId' | 'dedupeKey'>,
    requires?: string,
  ): Notice[] {
    const ids = [...new Set(recipients.filter((id): id is string => id !== null))];

    // Absent from the roster means deactivated or removed: no notice at all,
    // never mind whether the notice is about money.
    const allowed = ids.filter((id) => {
      const capabilities = this.allowed.get(id);
      if (!capabilities) return false;
      return requires ? capabilities.has(requires) : true;
    });

    return allowed.map((userId) => ({
      ...notice,
      userId,
      dedupeKey: `${notice.kind}:${notice.entityId}`,
    }));
  }

  /** Capability sets for everyone active, rebuilt at the start of each run. */
  private allowed = new Map<string, Set<string>>();

  /** Everyone in finance, who are told about money on every project. */
  private financeIds: string[] = [];

  private async loadRoster(): Promise<void> {
    const people = await this.prisma.user.findMany({
      where: { deletedAt: null, isActive: true },
      select: { id: true, role: true },
    });

    this.allowed = new Map(
      people.map((person) => [
        person.id,
        new Set<string>(
          isRole(person.role) ? (capabilitiesFor(person.role) as readonly string[]) : [],
        ),
      ]),
    );

    this.financeIds = people
      .filter((person) => person.role === ('FINANCE' satisfies Role))
      .map((person) => person.id);
  }

  private moneyPeople(): string[] {
    return this.financeIds;
  }
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Whole days from `from` to `to`, counted by calendar day rather than by hour. */
function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY);
}

function plural(count: number, word: string): string {
  return count === 1 ? word : `${word}s`;
}

function dueWording(due: Date, now: Date): string {
  const days = daysBetween(now, due);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** Day-first everywhere, matching the rest of the app. */
function onDay(date: Date): string {
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${String(date.getDate()).padStart(2, '0')} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

function formatMoney(minor: number, currency: string): string {
  const symbol = currency === 'INR' ? '₹' : '';
  const whole = minor % 100 === 0;
  const amount = (minor / 100).toLocaleString('en-IN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
  return symbol ? `${symbol}${amount}` : `${amount} ${currency}`;
}
