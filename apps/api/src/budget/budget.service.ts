import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CostCategory,
  CostEntrySummary,
  InvoiceStatus,
  InvoiceSummary,
  ProjectBudgetSummary,
} from '@pm-desk/types';
import {
  deriveBudgetState,
  isCostCategory,
  isInvoiceStatus,
  overageValue,
} from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateCostDto,
  CreateInvoiceDto,
  ListCostsQueryDto,
  ListInvoicesQueryDto,
  UpdateCostDto,
  UpdateInvoiceDto,
} from './dto';

const invoiceShape = {
  include: {
    project: {
      select: {
        id: true,
        code: true,
        name: true,
        client: { select: { id: true, name: true } },
      },
    },
    milestone: { select: { id: true, title: true } },
  },
} satisfies Prisma.InvoiceDefaultArgs;

type InvoiceRow = Prisma.InvoiceGetPayload<typeof invoiceShape>;

const DAY = 24 * 60 * 60 * 1000;

/**
 * Which status changes are allowed.
 *
 * A paid invoice does not go back to draft, and a cancelled one stays
 * cancelled — the number has been issued and may be sitting in someone's
 * accounts. Correcting a mistake means raising a credit, not rewriting
 * history.
 */
const ALLOWED_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  DRAFT: ['RAISED', 'CANCELLED'],
  RAISED: ['PAID', 'CANCELLED'],
  PAID: [],
  CANCELLED: [],
};

const COST_NOT_FUTURE =
  'A cost cannot be incurred in the future. Record it once it has been spent.';
const PAYMENT_NOT_FUTURE =
  'A payment cannot arrive in the future. Record it once the money is in.';

@Injectable()
export class BudgetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --- the rollup --------------------------------------------------------

  async summaries(
    projectId: string | undefined,
    actor: RequestUser,
  ): Promise<ProjectBudgetSummary[]> {
    const projects = await this.prisma.project.findMany({
      where: {
        // Asked for one project, it comes back even if archived — its figures
        // are part of the record. The portfolio rollup stays live-only, so
        // finished work does not sit in the running totals.
        ...(projectId ? { id: projectId } : { deletedAt: null }),
        ...this.projectScope(actor),
      },
      select: {
        id: true,
        code: true,
        name: true,
        currency: true,
        budgetAllocatedMinor: true,
        client: { select: { id: true, name: true } },
        costs: { where: { deletedAt: null }, select: { amountMinor: true } },
        invoices: {
          where: { deletedAt: null },
          select: {
            amountMinor: true,
            taxMinor: true,
            status: true,
            dueOn: true,
            contractId: true,
          },
        },
        contracts: {
          where: { deletedAt: null },
          select: {
            id: true,
            periodStart: true,
            periodEnd: true,
            bundledMinutes: true,
            overageRateMinor: true,
          },
        },
        tickets: {
          where: { deletedAt: null, billable: true },
          select: { minutesSpent: true, reportedAt: true },
        },
      },
    });

    const now = new Date();
    return projects
      .map((project) => {
        const spentMinor = project.costs.reduce((total, c) => total + c.amountMinor, 0);

        const live = project.invoices.filter((i) => i.status !== 'CANCELLED');
        // Only what has actually gone to the client counts as invoiced.
        const invoicedMinor = live
          .filter((i) => i.status === 'RAISED' || i.status === 'PAID')
          .reduce((t, i) => t + i.amountMinor + i.taxMinor, 0);
        const draftedMinor = live
          .filter((i) => i.status === 'DRAFT')
          .reduce((t, i) => t + i.amountMinor + i.taxMinor, 0);
        const receivedMinor = live
          .filter((i) => i.status === 'PAID')
          .reduce((t, i) => t + i.amountMinor + i.taxMinor, 0);
        const overdueMinor = live
          .filter((i) => i.status === 'RAISED' && i.dueOn !== null && i.dueOn < now)
          .reduce((t, i) => t + i.amountMinor + i.taxMinor, 0);

        const allocatedMinor = project.budgetAllocatedMinor;

        return {
          projectId: project.id,
          code: project.code,
          name: project.name,
          client: project.client,
          currency: project.currency,
          allocatedMinor,
          spentMinor,
          invoicedMinor,
          draftedMinor,
          receivedMinor,
          overdueMinor,
          varianceMinor: allocatedMinor === null ? null : allocatedMinor - spentMinor,
          burnPercent:
            allocatedMinor && allocatedMinor > 0
              ? Math.round((spentMinor / allocatedMinor) * 100)
              : null,
          state: deriveBudgetState(allocatedMinor, spentMinor),
          unbilledOverageMinor: this.unbilledOverage(project, now),
          contractIdForOverage:
            project.contracts.find((c) => c.periodStart <= now && c.periodEnd >= now)?.id ??
            null,
          costCount: project.costs.length,
          invoiceCount: project.invoices.length,
        } satisfies ProjectBudgetSummary;
      })
      .sort((a, b) => {
        const rank = (s: ProjectBudgetSummary) =>
          s.overdueMinor > 0 ? 0 : s.state === 'OVERSPENT' ? 1 : s.state === 'TIGHT' ? 2 : 3;
        return rank(a) - rank(b) || a.code.localeCompare(b.code);
      });
  }

  // --- costs -------------------------------------------------------------

  async listCosts(
    query: ListCostsQueryDto,
    actor: RequestUser,
  ): Promise<CostEntrySummary[]> {
    const costs = await this.prisma.costEntry.findMany({
      where: {
        deletedAt: null,
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.category ? { category: query.category } : {}),
        project: this.projectScope(actor),
      },
      include: { recordedBy: { select: { id: true, name: true } } },
      orderBy: { incurredOn: 'desc' },
    });

    return costs.map(toCost);
  }

  async createCost(
    dto: CreateCostDto,
    actor: RequestUser,
    request: Request,
  ): Promise<CostEntrySummary> {
    const project = await this.loadProject(dto.projectId, actor);
    this.assertNotFuture(dto.incurredOn, COST_NOT_FUTURE);

    const cost = await this.prisma.costEntry.create({
      data: {
        projectId: project.id,
        category: dto.category ?? 'OTHER',
        description: dto.description,
        vendor: dto.vendor?.trim() || null,
        amountMinor: dto.amountMinor,
        currency: dto.currency ?? project.currency,
        incurredOn: new Date(dto.incurredOn),
        recordedById: actor.id,
      },
      include: { recordedBy: { select: { id: true, name: true } } },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'cost.create',
      entity: 'CostEntry',
      entityId: cost.id,
      summary: `${actor.name} recorded a cost of ${cost.amountMinor} paise on ${project.code}`,
      metadata: { category: cost.category, amountMinor: cost.amountMinor },
      request,
    });

    return toCost(cost);
  }

  async updateCost(
    id: string,
    dto: UpdateCostDto,
    actor: RequestUser,
    request: Request,
  ): Promise<CostEntrySummary> {
    await this.loadCost(id, actor);
    if (dto.incurredOn) this.assertNotFuture(dto.incurredOn, COST_NOT_FUTURE);

    const cost = await this.prisma.costEntry.update({
      where: { id },
      data: {
        category: dto.category ?? undefined,
        description: dto.description ?? undefined,
        vendor: dto.vendor !== undefined ? dto.vendor.trim() || null : undefined,
        amountMinor: dto.amountMinor ?? undefined,
        incurredOn: dto.incurredOn ? new Date(dto.incurredOn) : undefined,
      },
      include: { recordedBy: { select: { id: true, name: true } } },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'cost.update',
      entity: 'CostEntry',
      entityId: id,
      summary: `${actor.name} updated a cost entry`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return toCost(cost);
  }

  async removeCost(id: string, actor: RequestUser, request: Request): Promise<void> {
    const cost = await this.loadCost(id, actor);

    await this.prisma.costEntry.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record({
      actorId: actor.id,
      action: 'cost.delete',
      entity: 'CostEntry',
      entityId: id,
      summary: `${actor.name} removed the cost "${cost.description}"`,
      request,
    });
  }

  // --- invoices ----------------------------------------------------------

  async listInvoices(
    query: ListInvoicesQueryDto,
    actor: RequestUser,
  ): Promise<InvoiceSummary[]> {
    const bucket = query.bucket ?? 'open';
    const now = new Date();
    const where: Prisma.InvoiceWhereInput = {
      deletedAt: null,
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.status ? { status: query.status } : {}),
      project: this.projectScope(actor),
    };

    if (!query.status) {
      if (bucket === 'open') where.status = { in: ['DRAFT', 'RAISED'] };
      else if (bucket === 'settled') where.status = { in: ['PAID', 'CANCELLED'] };
      else if (bucket === 'overdue') {
        where.status = 'RAISED';
        where.dueOn = { lt: now };
      }
    }

    const invoices = await this.prisma.invoice.findMany({ where, ...invoiceShape });
    return invoices.map((invoice) => toInvoice(invoice, now)).sort(byUrgency);
  }

  async createInvoice(
    dto: CreateInvoiceDto,
    actor: RequestUser,
    request: Request,
  ): Promise<InvoiceSummary> {
    const project = await this.loadProject(dto.projectId, actor);

    if (dto.milestoneId) {
      const milestone = await this.prisma.milestone.count({
        where: { id: dto.milestoneId, projectId: project.id },
      });
      if (!milestone) {
        throw new BadRequestException('That milestone is not on this project.');
      }
    }

    const invoice = await this.prisma.invoice.create({
      data: {
        projectId: project.id,
        number: await this.nextNumber(),
        title: dto.title,
        amountMinor: dto.amountMinor,
        taxMinor: dto.taxMinor ?? 0,
        currency: dto.currency ?? project.currency,
        status: 'DRAFT',
        issuedOn: dto.issuedOn ? new Date(dto.issuedOn) : null,
        dueOn: dto.dueOn ? new Date(dto.dueOn) : null,
        milestoneId: dto.milestoneId || null,
        contractId: dto.contractId || null,
        notes: dto.notes?.trim() || null,
      },
      ...invoiceShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'invoice.create',
      entity: 'Invoice',
      entityId: invoice.id,
      summary: `${actor.name} drafted ${invoice.number} on ${project.code}`,
      metadata: { amountMinor: invoice.amountMinor, taxMinor: invoice.taxMinor },
      request,
    });

    return toInvoice(invoice);
  }

  async updateInvoice(
    id: string,
    dto: UpdateInvoiceDto,
    actor: RequestUser,
    request: Request,
  ): Promise<InvoiceSummary> {
    const existing = await this.loadInvoice(id, actor);
    const from = safeStatus(existing.status);
    const to = dto.status ?? from;

    /**
     * A payment is recorded, not scheduled. Costs have refused future dates
     * from the start; money arriving did not, so an invoice could be marked
     * paid on a day that has not happened.
     */
    if (dto.paidOn) this.assertNotFuture(dto.paidOn, PAYMENT_NOT_FUTURE);

    if (to !== from && !ALLOWED_TRANSITIONS[from].includes(to)) {
      throw new ForbiddenException(
        `An invoice cannot go from ${from.toLowerCase()} to ${to.toLowerCase()}.` +
          (from === 'PAID' || from === 'CANCELLED'
            ? ' Raise a credit note instead of rewriting a settled invoice.'
            : ''),
      );
    }

    // Once it has left draft, the figures are what the client was told.
    const amountsChanged =
      (dto.amountMinor !== undefined && dto.amountMinor !== existing.amountMinor) ||
      (dto.taxMinor !== undefined && dto.taxMinor !== existing.taxMinor);
    if (amountsChanged && from !== 'DRAFT') {
      throw new ForbiddenException(
        'The amount can only be changed while the invoice is still a draft.',
      );
    }

    const now = new Date();
    const invoice = await this.prisma.invoice.update({
      where: { id },
      data: {
        title: dto.title ?? undefined,
        amountMinor: dto.amountMinor ?? undefined,
        taxMinor: dto.taxMinor ?? undefined,
        status: dto.status ?? undefined,
        // Dates follow the status, so neither has to be remembered separately.
        issuedOn:
          to === 'RAISED' && !existing.issuedOn
            ? (dto.issuedOn ? new Date(dto.issuedOn) : now)
            : dto.issuedOn !== undefined
              ? dto.issuedOn
                ? new Date(dto.issuedOn)
                : null
              : undefined,
        dueOn:
          dto.dueOn !== undefined ? (dto.dueOn ? new Date(dto.dueOn) : null) : undefined,
        paidOn:
          to === 'PAID'
            ? (dto.paidOn ? new Date(dto.paidOn) : now)
            : dto.paidOn !== undefined
              ? dto.paidOn
                ? new Date(dto.paidOn)
                : null
              : undefined,
        milestoneId: dto.milestoneId !== undefined ? dto.milestoneId || null : undefined,
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
      },
      ...invoiceShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: to !== from ? `invoice.${to.toLowerCase()}` : 'invoice.update',
      entity: 'Invoice',
      entityId: id,
      summary:
        to !== from
          ? `${actor.name} marked ${invoice.number} ${to.toLowerCase()}`
          : `${actor.name} updated ${invoice.number}`,
      metadata: { from, to, changed: Object.keys(dto) },
      request,
    });

    return toInvoice(invoice);
  }

  async removeInvoice(id: string, actor: RequestUser, request: Request): Promise<void> {
    const invoice = await this.loadInvoice(id, actor);

    if (safeStatus(invoice.status) !== 'DRAFT') {
      throw new ForbiddenException(
        `${invoice.number} has been issued. Cancel it rather than removing it, so the number is not lost.`,
      );
    }

    await this.prisma.invoice.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record({
      actorId: actor.id,
      action: 'invoice.delete',
      entity: 'Invoice',
      entityId: id,
      summary: `${actor.name} removed the draft ${invoice.number}`,
      request,
    });
  }

  // --- internals ---------------------------------------------------------

  /**
   * Every date here records something that has already happened — money
   * spent, money received. Money promised but not yet moved is a commitment,
   * which is a different thing and not modelled here.
   */
  private assertNotFuture(date: string, message: string): void {
    const when = new Date(date);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    if (when > endOfToday) throw new BadRequestException(message);
  }

  private projectScope(actor: RequestUser): Prisma.ProjectWhereInput {
    if (actor.capabilities.includes('project.read.all')) return {};
    return { OR: [{ managerId: actor.id }, { members: { some: { userId: actor.id } } }] };
  }

  /**
   * Only writers use this. An archived project's figures stay readable
   * through the summary, but nothing new is recorded against it — and it
   * says so rather than claiming the project is missing.
   */
  private async loadProject(projectId: string, actor: RequestUser) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...this.projectScope(actor) },
      select: { id: true, code: true, currency: true, deletedAt: true },
    });
    if (!project) throw new NotFoundException('That project does not exist.');
    if (project.deletedAt) {
      throw new ForbiddenException(
        'That project is archived, so nothing further can be billed to it.',
      );
    }
    return project;
  }

  private async loadCost(id: string, actor: RequestUser) {
    const cost = await this.prisma.costEntry.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
    });
    if (!cost) throw new NotFoundException('That cost entry does not exist.');
    return cost;
  }

  private async loadInvoice(id: string, actor: RequestUser) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
    });
    if (!invoice) throw new NotFoundException('That invoice does not exist.');
    return invoice;
  }

  /**
   * `INV-0001`, sequential across the business. The floor is the number of
   * invoices ever created, including cancelled and removed ones, so a number
   * is never handed out twice — it may already be in someone's accounts.
   */
  private async nextNumber(): Promise<string> {
    const prefix = process.env.INVOICE_PREFIX ?? 'INV';
    const [existing, everCreated] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { number: { startsWith: `${prefix}-` } },
        select: { number: true },
      }),
      this.prisma.invoice.count(),
    ]);

    const highest = existing.reduce((max, { number }) => {
      const n = Number.parseInt(number.slice(prefix.length + 1), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, everCreated);

    return `${prefix}-${String(highest + 1).padStart(4, '0')}`;
  }

  /**
   * Maintenance overage on the period covering today, less what has already
   * been invoiced against this project since that period began. A rough
   * figure on purpose: it is a prompt to raise an invoice, not an accounting
   * entry.
   */
  private unbilledOverage(
    project: {
      contracts: {
        id: string;
        periodStart: Date;
        periodEnd: Date;
        bundledMinutes: number;
        overageRateMinor: number | null;
      }[];
      tickets: { minutesSpent: number; reportedAt: Date }[];
      invoices: {
        amountMinor: number;
        taxMinor: number;
        status: string;
        dueOn: Date | null;
        contractId: string | null;
      }[];
    },
    now: Date,
  ): number {
    const current = project.contracts.find(
      (c) => c.periodStart <= now && c.periodEnd >= now,
    );
    if (!current || current.overageRateMinor === null) return 0;

    const consumed = project.tickets
      .filter((t) => t.reportedAt >= current.periodStart && t.reportedAt <= current.periodEnd)
      .reduce((total, t) => total + t.minutesSpent, 0);

    const overage = Math.max(0, consumed - current.bundledMinutes);
    const worth = overageValue(overage, current.overageRateMinor) ?? 0;
    if (worth === 0) return 0;

    /**
     * Only invoices raised against this contract count against it, and a
     * cancelled one does not count at all — cancelling leaves the money
     * unbilled again. Subtracting every invoice on the project, as this
     * first did, hid the prompt the moment anything else was billed.
     */
    const billed = project.invoices
      .filter((i) => i.contractId === current.id && i.status !== 'CANCELLED')
      // The overage is worth minutes times a rate, which is a figure before
      // tax. Counting the tax too made each invoice look as though it had
      // covered more of the work than it had.
      .reduce((total, i) => total + i.amountMinor, 0);

    return Math.max(0, worth - billed);
  }
}

type CostRow = {
  id: string;
  projectId: string;
  category: string;
  description: string;
  vendor: string | null;
  amountMinor: number;
  currency: string;
  incurredOn: Date;
  createdAt: Date;
  recordedBy: { id: string; name: string } | null;
};

function toCost(cost: CostRow): CostEntrySummary {
  return {
    id: cost.id,
    projectId: cost.projectId,
    category: (isCostCategory(cost.category) ? cost.category : 'OTHER') as CostCategory,
    description: cost.description,
    vendor: cost.vendor,
    amountMinor: cost.amountMinor,
    currency: cost.currency,
    incurredOn: cost.incurredOn.toISOString(),
    recordedBy: cost.recordedBy,
    createdAt: cost.createdAt.toISOString(),
  };
}

const safeStatus = (value: string): InvoiceStatus =>
  isInvoiceStatus(value) ? value : 'DRAFT';

function toInvoice(invoice: InvoiceRow, now = new Date()): InvoiceSummary {
  const status = safeStatus(invoice.status);
  const isOverdue =
    status === 'RAISED' && invoice.dueOn !== null && invoice.dueOn < now;

  return {
    id: invoice.id,
    number: invoice.number,
    project: {
      id: invoice.project.id,
      code: invoice.project.code,
      name: invoice.project.name,
    },
    client: invoice.project.client,
    title: invoice.title,
    amountMinor: invoice.amountMinor,
    taxMinor: invoice.taxMinor,
    totalMinor: invoice.amountMinor + invoice.taxMinor,
    currency: invoice.currency,
    status,
    isOverdue,
    daysOverdue:
      isOverdue && invoice.dueOn
        ? Math.max(0, Math.floor((now.getTime() - invoice.dueOn.getTime()) / DAY))
        : 0,
    issuedOn: invoice.issuedOn?.toISOString() ?? null,
    dueOn: invoice.dueOn?.toISOString() ?? null,
    paidOn: invoice.paidOn?.toISOString() ?? null,
    milestone: invoice.milestone,
    contractId: invoice.contractId,
    notes: invoice.notes,
    createdAt: invoice.createdAt.toISOString(),
  };
}

/** Overdue first, then what is owed, then everything settled. */
function byUrgency(a: InvoiceSummary, b: InvoiceSummary): number {
  const rank = (i: InvoiceSummary) =>
    i.isOverdue ? 0 : i.status === 'RAISED' ? 1 : i.status === 'DRAFT' ? 2 : 3;
  return rank(a) - rank(b) || b.daysOverdue - a.daysOverdue || a.number.localeCompare(b.number);
}
