import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CheckKind,
  MaintenanceCheckSummary,
  MaintenanceContractSummary,
} from '@pm-desk/types';
import {
  deriveBundleState,
  deriveContractState,
  isCheckKind,
  overageValue,
  wholeDaysBetween,
} from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CompleteCheckDto,
  CreateCheckDto,
  CreateContractDto,
  ListContractsQueryDto,
  UpdateCheckDto,
  UpdateContractDto,
} from './dto';

const contractShape = {
  include: {
    project: {
      select: {
        id: true,
        code: true,
        name: true,
        client: { select: { id: true, name: true } },
      },
    },
  },
} satisfies Prisma.MaintenanceContractDefaultArgs;

type ContractRow = Prisma.MaintenanceContractGetPayload<typeof contractShape>;

const DUE_SOON_DAYS = 14;

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --- contracts ---------------------------------------------------------

  async listContracts(
    query: ListContractsQueryDto,
    actor: RequestUser,
  ): Promise<MaintenanceContractSummary[]> {
    const bucket = query.bucket ?? 'live';
    const where: Prisma.MaintenanceContractWhereInput = {
      deletedAt: null,
      // Archived projects keep their contracts listed. A contract cannot be
      // live when a project is archived, so this never clutters the current
      // view — but last year's terms stay findable.
      project: this.projectScope(actor),
    };

    if (query.projectId) where.projectId = query.projectId;
    if (bucket === 'live') where.periodEnd = { gte: new Date() };
    else if (bucket === 'expired') where.periodEnd = { lt: new Date() };

    const contracts = await this.prisma.maintenanceContract.findMany({
      where,
      ...contractShape,
    });

    const summaries = await Promise.all(
      contracts.map((contract) => this.toSummary(contract)),
    );

    // Whatever needs attention first: renewals due, then bundles running out.
    return summaries.sort((a, b) => {
      const rank = (s: MaintenanceContractSummary) =>
        s.state === 'DUE_RENEWAL' ? 0 : s.bundleState === 'EXHAUSTED' ? 1 : s.state === 'ACTIVE' ? 2 : 3;
      return rank(a) - rank(b) || a.daysToRenewal - b.daysToRenewal;
    });
  }

  async findContract(id: string, actor: RequestUser): Promise<MaintenanceContractSummary> {
    return this.toSummary(await this.loadContract(id, actor));
  }

  async createContract(
    dto: CreateContractDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MaintenanceContractSummary> {
    await this.assertProjectVisible(dto.projectId, actor);

    const start = new Date(dto.periodStart);
    const end = new Date(dto.periodEnd);
    if (end <= start) {
      throw new BadRequestException('The contract has to end after it starts.');
    }
    await this.assertNoOverlap(dto.projectId, start, end);

    const contract = await this.prisma.maintenanceContract.create({
      data: {
        projectId: dto.projectId,
        label: dto.label,
        periodStart: start,
        periodEnd: end,
        bundledMinutes: dto.bundledMinutes ?? 0,
        overageRateMinor: dto.overageRateMinor ?? null,
        currency: dto.currency ?? 'INR',
        renewalNoticeDays: dto.renewalNoticeDays ?? 30,
        autoRenew: dto.autoRenew ?? false,
        notes: dto.notes?.trim() || null,
      },
      ...contractShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'amc.create',
      entity: 'MaintenanceContract',
      entityId: contract.id,
      summary: `${actor.name} added ${contract.label} to ${contract.project.code}`,
      metadata: { bundledMinutes: contract.bundledMinutes },
      request,
    });

    return this.toSummary(contract);
  }

  async updateContract(
    id: string,
    dto: UpdateContractDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MaintenanceContractSummary> {
    const existing = await this.loadContract(id, actor);

    const start = dto.periodStart ? new Date(dto.periodStart) : existing.periodStart;
    const end = dto.periodEnd ? new Date(dto.periodEnd) : existing.periodEnd;
    if (end <= start) {
      throw new BadRequestException('The contract has to end after it starts.');
    }
    if (dto.periodStart || dto.periodEnd) {
      await this.assertNoOverlap(existing.projectId, start, end, id);
    }

    const contract = await this.prisma.maintenanceContract.update({
      where: { id },
      data: {
        label: dto.label ?? undefined,
        periodStart: dto.periodStart ? start : undefined,
        periodEnd: dto.periodEnd ? end : undefined,
        bundledMinutes: dto.bundledMinutes ?? undefined,
        overageRateMinor:
          dto.overageRateMinor !== undefined ? dto.overageRateMinor : undefined,
        currency: dto.currency ?? undefined,
        renewalNoticeDays: dto.renewalNoticeDays ?? undefined,
        autoRenew: dto.autoRenew ?? undefined,
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
      },
      ...contractShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'amc.update',
      entity: 'MaintenanceContract',
      entityId: id,
      summary: `${actor.name} updated ${contract.label} on ${contract.project.code}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return this.toSummary(contract);
  }

  /**
   * Starts the next period from the day after this one ends, carrying the
   * terms forward. Renewing by hand every year invites a gap nobody notices
   * until a client asks why their request is being billed.
   */
  async renewContract(
    id: string,
    actor: RequestUser,
    request: Request,
  ): Promise<MaintenanceContractSummary> {
    const existing = await this.loadContract(id, actor);

    const start = new Date(existing.periodEnd.getTime() + 24 * 60 * 60 * 1000);
    const end = new Date(start);
    end.setFullYear(end.getFullYear() + 1);
    end.setDate(end.getDate() - 1);

    await this.assertNoOverlap(existing.projectId, start, end);

    const renewed = await this.prisma.maintenanceContract.create({
      data: {
        projectId: existing.projectId,
        label: nextLabel(existing.label, start),
        periodStart: start,
        periodEnd: end,
        bundledMinutes: existing.bundledMinutes,
        overageRateMinor: existing.overageRateMinor,
        currency: existing.currency,
        renewalNoticeDays: existing.renewalNoticeDays,
        autoRenew: existing.autoRenew,
      },
      ...contractShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'amc.renew',
      entity: 'MaintenanceContract',
      entityId: renewed.id,
      summary: `${actor.name} renewed ${existing.label} on ${renewed.project.code} as ${renewed.label}`,
      metadata: { previousId: existing.id },
      request,
    });

    return this.toSummary(renewed);
  }

  async archiveContract(id: string, actor: RequestUser, request: Request): Promise<void> {
    const contract = await this.loadContract(id, actor);

    await this.prisma.maintenanceContract.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'amc.archive',
      entity: 'MaintenanceContract',
      entityId: id,
      summary: `${actor.name} archived ${contract.label} on ${contract.project.code}`,
      request,
    });
  }

  // --- checks ------------------------------------------------------------

  async listChecks(
    projectId: string | undefined,
    actor: RequestUser,
  ): Promise<MaintenanceCheckSummary[]> {
    const checks = await this.prisma.maintenanceCheck.findMany({
      where: {
        deletedAt: null,
        ...(projectId ? { projectId } : {}),
        project: this.projectScope(actor),
      },
      include: { project: { select: { deletedAt: true } } },
      orderBy: { dueAt: 'asc' },
    });

    const now = new Date();
    return checks.map((check) => toCheckSummary(check, now));
  }

  async createCheck(
    dto: CreateCheckDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MaintenanceCheckSummary> {
    await this.assertProjectVisible(dto.projectId, actor);

    const check = await this.prisma.maintenanceCheck.create({
      data: {
        projectId: dto.projectId,
        kind: dto.kind ?? 'OTHER',
        label: dto.label,
        dueAt: new Date(dto.dueAt),
        intervalDays: dto.intervalDays ?? null,
        notes: dto.notes?.trim() || null,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'check.create',
      entity: 'MaintenanceCheck',
      entityId: check.id,
      summary: `${actor.name} added the check "${check.label}"`,
      request,
    });

    return toCheckSummary(check);
  }

  async updateCheck(
    id: string,
    dto: UpdateCheckDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MaintenanceCheckSummary> {
    await this.loadCheck(id, actor);

    const check = await this.prisma.maintenanceCheck.update({
      where: { id },
      data: {
        kind: dto.kind ?? undefined,
        label: dto.label ?? undefined,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
        intervalDays: dto.intervalDays !== undefined ? dto.intervalDays : undefined,
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'check.update',
      entity: 'MaintenanceCheck',
      entityId: id,
      summary: `${actor.name} updated the check "${check.label}"`,
      request,
    });

    return toCheckSummary(check);
  }

  /**
   * Marks it done and rolls it forward. A repeating check moves on by its own
   * interval from today — not from the old due date, or a check left late
   * would immediately be due again.
   */
  async completeCheck(
    id: string,
    dto: CompleteCheckDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MaintenanceCheckSummary> {
    const existing = await this.loadCheck(id, actor);
    const now = new Date();

    let nextDue: Date;
    if (dto.nextDueAt) {
      nextDue = new Date(dto.nextDueAt);
    } else if (existing.intervalDays) {
      // From today, not from the old due date — a check left late should not
      // come back due the moment it is done.
      nextDue = new Date(now.getTime() + existing.intervalDays * 24 * 60 * 60 * 1000);
    } else {
      // A one-off is finished. Its date stays put and `isDone` takes it out
      // of the due lists; inventing a date a year out would bring back
      // something nobody has to do twice.
      nextDue = existing.dueAt;
    }

    const check = await this.prisma.maintenanceCheck.update({
      where: { id },
      data: {
        lastCompletedAt: now,
        lastCompletedById: actor.id,
        dueAt: nextDue,
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'check.complete',
      entity: 'MaintenanceCheck',
      entityId: id,
      summary: existing.intervalDays
        ? `${actor.name} completed "${check.label}"; next due ${nextDue.toISOString().slice(0, 10)}`
        : `${actor.name} completed the one-off check "${check.label}"`,
      request,
    });

    return toCheckSummary(check);
  }

  async removeCheck(id: string, actor: RequestUser, request: Request): Promise<void> {
    const check = await this.loadCheck(id, actor);

    await this.prisma.maintenanceCheck.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'check.delete',
      entity: 'MaintenanceCheck',
      entityId: id,
      summary: `${actor.name} removed the check "${check.label}"`,
      request,
    });
  }

  // --- internals ---------------------------------------------------------

  private projectScope(actor: RequestUser): Prisma.ProjectWhereInput {
    if (actor.capabilities.includes('project.read.all')) return {};
    return { OR: [{ managerId: actor.id }, { members: { some: { userId: actor.id } } }] };
  }

  private async assertProjectVisible(projectId: string, actor: RequestUser): Promise<void> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null, ...this.projectScope(actor) },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('That project does not exist.');
  }

  private async loadContract(id: string, actor: RequestUser): Promise<ContractRow> {
    const contract = await this.prisma.maintenanceContract.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
      ...contractShape,
    });
    if (!contract) throw new NotFoundException('That contract does not exist.');
    return contract;
  }

  private async loadCheck(id: string, actor: RequestUser) {
    const check = await this.prisma.maintenanceCheck.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
    });
    if (!check) throw new NotFoundException('That check does not exist.');
    return check;
  }

  /**
   * Two contracts covering the same day would make "how many hours are left"
   * unanswerable, so periods on a project may not overlap.
   */
  private async assertNoOverlap(
    projectId: string,
    start: Date,
    end: Date,
    exceptId?: string,
  ): Promise<void> {
    const clash = await this.prisma.maintenanceContract.findFirst({
      where: {
        projectId,
        deletedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
        periodStart: { lte: end },
        periodEnd: { gte: start },
      },
      select: { label: true },
    });

    if (clash) {
      throw new ConflictException(
        `Those dates overlap "${clash.label}". Contracts on a project cannot cover the same days.`,
      );
    }
  }

  /**
   * Consumed time is billable ticket minutes on this project, attributed by
   * when the client reported it — the same date the ticket's own age counts
   * from, so a request and the time spent on it never land in different years.
   */
  private async consumedMinutesFor(contract: ContractRow): Promise<number> {
    const result = await this.prisma.ticket.aggregate({
      where: {
        projectId: contract.projectId,
        deletedAt: null,
        billable: true,
        reportedAt: { gte: contract.periodStart, lte: contract.periodEnd },
      },
      _sum: { minutesSpent: true },
    });
    return result._sum.minutesSpent ?? 0;
  }

  private async toSummary(contract: ContractRow): Promise<MaintenanceContractSummary> {
    const now = new Date();
    const state = deriveContractState(
      contract.periodStart,
      contract.periodEnd,
      contract.renewalNoticeDays,
      now,
    );
    const isCurrent = state === 'ACTIVE' || state === 'DUE_RENEWAL';

    const [consumedMinutes, checksOverdue, successor] = await Promise.all([
      this.consumedMinutesFor(contract),
      isCurrent
        ? this.prisma.maintenanceCheck.count({
            where: {
              projectId: contract.projectId,
              deletedAt: null,
              dueAt: { lt: now },
              project: { deletedAt: null },
              // A finished one-off is done, not overdue.
              NOT: { AND: [{ intervalDays: null }, { lastCompletedAt: { not: null } }] },
            },
          })
        : Promise.resolve(0),
      this.prisma.maintenanceContract.count({
        where: {
          projectId: contract.projectId,
          deletedAt: null,
          periodStart: { gt: contract.periodStart },
        },
      }),
    ]);

    const bundled = contract.bundledMinutes;
    const remaining = Math.max(0, bundled - consumedMinutes);
    const overageMinutes = Math.max(0, consumedMinutes - bundled);

    return {
      id: contract.id,
      project: {
        id: contract.project.id,
        code: contract.project.code,
        name: contract.project.name,
      },
      client: contract.project.client,
      label: contract.label,
      periodStart: contract.periodStart.toISOString(),
      periodEnd: contract.periodEnd.toISOString(),
      bundledMinutes: bundled,
      consumedMinutes,
      remainingMinutes: remaining,
      // Not capped: at 11h40m of 10h the honest answer is 117%.
      percentUsed: bundled > 0 ? Math.round((consumedMinutes / bundled) * 100) : 0,
      isOverBundle: bundled > 0 && consumedMinutes > bundled,
      bundleState: deriveBundleState(bundled, consumedMinutes),
      overageMinutes,
      overageRateMinor: contract.overageRateMinor,
      overageValueMinor: overageValue(overageMinutes, contract.overageRateMinor),
      currency: contract.currency,
      renewalNoticeDays: contract.renewalNoticeDays,
      autoRenew: contract.autoRenew,
      daysToRenewal: wholeDaysBetween(now, contract.periodEnd),
      state,
      notes: contract.notes,
      checksOverdue,
      hasSuccessor: successor > 0,
      createdAt: contract.createdAt.toISOString(),
    };
  }
}

type CheckRow = {
  id: string;
  projectId: string;
  kind: string;
  label: string;
  notes: string | null;
  dueAt: Date;
  intervalDays: number | null;
  lastCompletedAt: Date | null;
  project?: { deletedAt: Date | null };
};

function toCheckSummary(check: CheckRow, now = new Date()): MaintenanceCheckSummary {
  const daysUntilDue = wholeDaysBetween(now, check.dueAt);
  const isRecurring = check.intervalDays !== null;
  const isDone = !isRecurring && check.lastCompletedAt !== null;
  // Archiving a project parks its checks: nobody is working on it, so
  // nothing there should keep raising its hand.
  const isPaused = check.project?.deletedAt != null;
  const dormant = isDone || isPaused;

  return {
    id: check.id,
    projectId: check.projectId,
    kind: (isCheckKind(check.kind) ? check.kind : 'OTHER') as CheckKind,
    label: check.label,
    notes: check.notes,
    dueAt: check.dueAt.toISOString(),
    intervalDays: check.intervalDays,
    lastCompletedAt: check.lastCompletedAt?.toISOString() ?? null,
    daysOverdue: dormant ? 0 : Math.max(0, -daysUntilDue),
    daysUntilDue,
    isOverdue: !dormant && daysUntilDue < 0,
    isDueSoon: !dormant && daysUntilDue >= 0 && daysUntilDue <= DUE_SOON_DAYS,
    isRecurring,
    isDone,
    isPaused,
  };
}

/** `AMC 2026-27` renews to `AMC 2027-28`; anything else gets the year appended. */
function nextLabel(label: string, start: Date): string {
  const span = /(\d{4})\s*-\s*(\d{2,4})\s*$/.exec(label);
  if (span) {
    const from = Number(span[1]) + 1;
    const to = String(from + 1).slice(-2);
    return `${label.slice(0, span.index)}${from}-${to}`.trim();
  }
  return `${label} ${start.getFullYear()}`;
}
