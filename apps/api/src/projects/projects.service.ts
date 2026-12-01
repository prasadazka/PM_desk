import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { MilestoneSummary, ProjectDetail, ProjectSummary } from '@pm-desk/types';
import { CLOSED_PROJECT_STATUSES, CLOSED_TICKET_STATUSES } from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateMilestoneDto,
  CreateProjectDto,
  ListProjectsQueryDto,
  UpdateMilestoneDto,
  UpdateProjectDto,
} from './dto';
import { projectShape, toMilestone, toProjectDetail, toProjectSummary } from './project-mapper';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --- reading -----------------------------------------------------------

  async list(query: ListProjectsQueryDto, actor: RequestUser): Promise<ProjectSummary[]> {
    const bucket = query.bucket ?? 'open';
    // Archived projects are hidden everywhere else, but they still have to be
    // findable — a code turns up in an old invoice and someone needs to look
    // it up.
    const where: Prisma.ProjectWhereInput =
      bucket === 'archived' ? { deletedAt: { not: null } } : { deletedAt: null };
    const and: Prisma.ProjectWhereInput[] = [this.visibilityFilter(actor)];

    if (query.mine === 'true') and.push(this.ownFilter(actor));

    if (query.status) where.status = query.status;
    else if (bucket === 'open') where.status = { notIn: [...CLOSED_PROJECT_STATUSES] };
    else if (bucket === 'closed') where.status = { in: [...CLOSED_PROJECT_STATUSES] };

    if (query.clientId) where.clientId = query.clientId;
    if (query.managerId) where.managerId = query.managerId;
    if (query.type) where.type = query.type;

    if (query.search) {
      and.push({
        OR: [
          { name: { contains: query.search } },
          { code: { contains: query.search } },
          { description: { contains: query.search } },
          { client: { name: { contains: query.search } } },
        ],
      });
    }

    // Every listed tag must be present, not just one of them.
    const tagIds = (query.tagIds ?? '').split(',').map((t) => t.trim()).filter(Boolean);
    for (const tagId of tagIds) and.push({ tags: { some: { tagId } } });

    where.AND = and;

    const projects = await this.prisma.project.findMany({
      where,
      ...projectShape,
    });
    const now = new Date();

    return projects
      .map((project) => this.withMoneyVisibility(toProjectSummary(project, now), actor))
      .sort(byUrgency);
  }

  async findOne(id: string, actor: RequestUser): Promise<ProjectDetail> {
    const project = await this.loadVisible(id, actor, { allowArchived: true });
    return this.withMoneyVisibility(toProjectDetail(project), actor);
  }

  /** What `nextCode()` would hand out right now, for the create form's hint. */
  async previewNextCode(): Promise<{ code: string }> {
    return { code: await this.nextCode() };
  }

  // --- writing -----------------------------------------------------------

  async create(
    dto: CreateProjectDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectDetail> {
    await this.assertReferencesExist(dto.clientId, dto.managerId, dto.teamId, dto.tagIds);
    this.assertDatesMakeSense(dto.startDate, dto.plannedEndDate, dto.revisedEndDate);

    const code = dto.code ?? (await this.nextCode());
    const clash = await this.prisma.project.findUnique({ where: { code }, select: { id: true } });
    if (clash) {
      throw new ConflictException(`Project code ${code} is already in use.`);
    }

    const members = dedupeMembers(dto.members, dto.managerId);

    const project = await this.prisma.project.create({
      data: {
        code,
        name: dto.name,
        description: dto.description?.trim() || null,
        clientId: dto.clientId,
        managerId: dto.managerId,
        teamId: dto.teamId || null,
        type: dto.type ?? 'NEW_BUILD',
        status: dto.status ?? 'PLANNING',
        priority: dto.priority ?? 'P2',
        startDate: new Date(dto.startDate),
        plannedEndDate: new Date(dto.plannedEndDate),
        revisedEndDate: dto.revisedEndDate ? new Date(dto.revisedEndDate) : null,
        actualEndDate: dto.actualEndDate ? new Date(dto.actualEndDate) : null,
        progressOverride: dto.progressOverride ?? null,
        budgetAllocatedMinor: dto.budgetAllocatedMinor ?? null,
        currency: dto.currency ?? 'INR',
        billingModel: dto.billingModel ?? 'FIXED',
        createdById: actor.id,
        members: { create: members },
        tags: dto.tagIds?.length
          ? { create: dto.tagIds.map((tagId) => ({ tagId })) }
          : undefined,
      },
      ...projectShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'project.create',
      entity: 'Project',
      entityId: project.id,
      summary: `${actor.name} created ${project.code} — ${project.name}`,
      metadata: { clientId: dto.clientId, managerId: dto.managerId },
      request,
    });

    return toProjectDetail(project);
  }

  async update(
    id: string,
    dto: UpdateProjectDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectDetail> {
    const existing = await this.loadVisible(id, actor, { allowArchived: true });
    assertNotArchived(existing);

    await this.assertReferencesExist(dto.clientId, dto.managerId, dto.teamId ?? undefined, dto.tagIds);
    this.assertDatesMakeSense(
      dto.startDate ?? existing.startDate.toISOString(),
      dto.plannedEndDate ?? existing.plannedEndDate.toISOString(),
      dto.revisedEndDate !== undefined
        ? dto.revisedEndDate
        : (existing.revisedEndDate?.toISOString() ?? null),
    );

    if (dto.code && dto.code !== existing.code) {
      const clash = await this.prisma.project.findUnique({
        where: { code: dto.code },
        select: { id: true },
      });
      if (clash) throw new ConflictException(`Project code ${dto.code} is already in use.`);
    }

    const managerId = dto.managerId ?? existing.managerId;
    const members = dto.members ? dedupeMembers(dto.members, managerId) : undefined;

    const project = await this.prisma.project.update({
      where: { id },
      data: {
        code: dto.code ?? undefined,
        name: dto.name ?? undefined,
        description:
          dto.description !== undefined ? dto.description.trim() || null : undefined,
        clientId: dto.clientId ?? undefined,
        managerId: dto.managerId ?? undefined,
        teamId: dto.teamId !== undefined ? dto.teamId || null : undefined,
        type: dto.type ?? undefined,
        status: dto.status ?? undefined,
        priority: dto.priority ?? undefined,
        startDate: dto.startDate ? new Date(dto.startDate) : undefined,
        plannedEndDate: dto.plannedEndDate ? new Date(dto.plannedEndDate) : undefined,
        revisedEndDate:
          dto.revisedEndDate !== undefined
            ? dto.revisedEndDate
              ? new Date(dto.revisedEndDate)
              : null
            : undefined,
        actualEndDate:
          dto.actualEndDate !== undefined
            ? dto.actualEndDate
              ? new Date(dto.actualEndDate)
              : null
            : undefined,
        progressOverride:
          dto.progressOverride !== undefined ? dto.progressOverride : undefined,
        budgetAllocatedMinor:
          dto.budgetAllocatedMinor !== undefined ? dto.budgetAllocatedMinor : undefined,
        currency: dto.currency ?? undefined,
        billingModel: dto.billingModel ?? undefined,
        members: members ? { deleteMany: {}, create: members } : undefined,
        tags: dto.tagIds
          ? { deleteMany: {}, create: dto.tagIds.map((tagId) => ({ tagId })) }
          : undefined,
      },
      ...projectShape,
    });

    const movedEnd =
      dto.revisedEndDate !== undefined &&
      dto.revisedEndDate !== (existing.revisedEndDate?.toISOString() ?? null);

    await this.audit.record({
      actorId: actor.id,
      action: movedEnd ? 'project.deadline_change' : 'project.update',
      entity: 'Project',
      entityId: id,
      summary: movedEnd
        ? `${actor.name} moved the end date on ${project.code} to ${
            dto.revisedEndDate ? dto.revisedEndDate.slice(0, 10) : 'the original plan'
          }`
        : `${actor.name} updated ${project.code}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return toProjectDetail(project);
  }

  async archive(id: string, actor: RequestUser, request: Request): Promise<void> {
    const project = await this.loadVisible(id, actor, { allowArchived: true });
    if (project.deletedAt) {
      throw new ForbiddenException('That project is already archived.');
    }

    /**
     * Open tickets block the archive, the same way live projects block
     * archiving a client. Archiving used to take them out of every list
     * silently — including client requests nobody had answered.
     */
    const open = await this.prisma.ticket.count({
      where: {
        projectId: id,
        deletedAt: null,
        status: { notIn: [...CLOSED_TICKET_STATUSES] },
      },
    });
    if (open > 0) {
      throw new ConflictException(
        `${project.code} still has ${open} open ticket${
          open === 1 ? '' : 's'
        }. Resolve or close them first.`,
      );
    }

    /**
     * A running contract has money attached — unbilled overage, hours a
     * client has paid for. Archiving used to take it off every screen with
     * nothing said.
     */
    const live = await this.prisma.maintenanceContract.count({
      where: { projectId: id, deletedAt: null, periodEnd: { gte: new Date() } },
    });
    if (live > 0) {
      // `live` counts anything whose period has not ended, which includes
      // next year's renewal. Calling that "running" was wrong.
      throw new ConflictException(
        `${project.code} has ${live} maintenance contract${
          live === 1 ? '' : 's'
        } still live or upcoming. Remove ${live === 1 ? 'it' : 'them'} first.`,
      );
    }

    await this.prisma.project.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'CANCELLED' },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'project.archive',
      entity: 'Project',
      entityId: id,
      summary: `${actor.name} archived ${project.code} — ${project.name}`,
      request,
    });
  }

  /**
   * Puts an archived project back. Archiving is otherwise one-way, which
   * makes a mis-aimed tap permanent — and now that an archived project can
   * be opened and read, there is an obvious place to undo it from.
   *
   * The status goes back to ON_HOLD rather than to whatever it was before:
   * archiving set it to CANCELLED and did not record the old value, so
   * guessing would be inventing. Somebody picks the real one from the edit
   * form, which is a decision rather than a default.
   */
  async restore(id: string, actor: RequestUser, request: Request): Promise<ProjectDetail> {
    const project = await this.loadVisible(id, actor, { allowArchived: true });
    if (!project.deletedAt) {
      throw new ConflictException('That project is not archived.');
    }

    const restored = await this.prisma.project.update({
      where: { id },
      data: { deletedAt: null, status: 'ON_HOLD' },
      ...projectShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'project.restore',
      entity: 'Project',
      entityId: id,
      summary: `${actor.name} restored ${project.code} — ${project.name}`,
      request,
    });

    return this.withMoneyVisibility(toProjectDetail(restored), actor);
  }

  // --- milestones --------------------------------------------------------

  async addMilestone(
    projectId: string,
    dto: CreateMilestoneDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MilestoneSummary> {
    const project = await this.loadVisible(projectId, actor, { allowArchived: true });
    assertNotArchived(project);
    await this.assertUserExists(dto.ownerId);

    const status = dto.status ?? 'PENDING';
    const milestone = await this.prisma.milestone.create({
      data: {
        projectId: project.id,
        title: dto.title,
        deliverable: dto.deliverable?.trim() || null,
        dueDate: new Date(dto.dueDate),
        status,
        ownerId: dto.ownerId || null,
        sortOrder: dto.sortOrder ?? project.milestones.length,
        completedAt: status === 'DONE' ? new Date() : null,
      },
      include: { owner: { select: { id: true, name: true } } },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'milestone.create',
      entity: 'Milestone',
      entityId: milestone.id,
      summary: `${actor.name} added the milestone "${milestone.title}" to ${project.code}`,
      request,
    });

    return toMilestone(milestone);
  }

  async updateMilestone(
    projectId: string,
    milestoneId: string,
    dto: UpdateMilestoneDto,
    actor: RequestUser,
    request: Request,
  ): Promise<MilestoneSummary> {
    const project = await this.loadVisible(projectId, actor, { allowArchived: true });
    assertNotArchived(project);
    const existing = project.milestones.find((m) => m.id === milestoneId);
    if (!existing) throw new NotFoundException('That milestone does not exist.');

    await this.assertUserExists(dto.ownerId);

    const nextStatus = dto.status ?? existing.status;
    const becameDone = nextStatus === 'DONE' && existing.status !== 'DONE';
    const reopened = nextStatus !== 'DONE' && existing.status === 'DONE';

    const milestone = await this.prisma.milestone.update({
      where: { id: milestoneId },
      data: {
        title: dto.title ?? undefined,
        deliverable:
          dto.deliverable !== undefined ? dto.deliverable.trim() || null : undefined,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        status: dto.status ?? undefined,
        ownerId: dto.ownerId !== undefined ? dto.ownerId || null : undefined,
        sortOrder: dto.sortOrder ?? undefined,
        // Kept in step with the status, so "when was it finished" is never a
        // separate thing to remember.
        completedAt: becameDone ? new Date() : reopened ? null : undefined,
      },
      include: { owner: { select: { id: true, name: true } } },
    });

    await this.audit.record({
      actorId: actor.id,
      action: becameDone ? 'milestone.complete' : 'milestone.update',
      entity: 'Milestone',
      entityId: milestoneId,
      summary: becameDone
        ? `${actor.name} completed "${milestone.title}" on ${project.code}`
        : `${actor.name} updated "${milestone.title}" on ${project.code}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return toMilestone(milestone);
  }

  async removeMilestone(
    projectId: string,
    milestoneId: string,
    actor: RequestUser,
    request: Request,
  ): Promise<void> {
    const project = await this.loadVisible(projectId, actor, { allowArchived: true });
    assertNotArchived(project);
    const existing = project.milestones.find((m) => m.id === milestoneId);
    if (!existing) throw new NotFoundException('That milestone does not exist.');

    await this.prisma.milestone.delete({ where: { id: milestoneId } });

    await this.audit.record({
      actorId: actor.id,
      action: 'milestone.delete',
      entity: 'Milestone',
      entityId: milestoneId,
      summary: `${actor.name} removed "${existing.title}" from ${project.code}`,
      request,
    });
  }

  // --- internals ---------------------------------------------------------

  /**
   * What this caller is allowed to see. `project.read.all` is the whole
   * portfolio; otherwise it is only what they manage or work on. The query is
   * scoped here — the UI never does the filtering.
   */
  /**
   * Money is withheld from anyone without `budget.view`, server-side.
   * The allocated figure used to come back for everyone and show on the
   * project page, which made the rest of the hiding pointless.
   */
  private withMoneyVisibility<T extends ProjectSummary>(project: T, actor: RequestUser): T {
    if (actor.capabilities.includes('budget.view')) return project;
    return { ...project, budgetAllocatedMinor: null, outstandingInvoiceMinor: null };
  }

  private visibilityFilter(actor: RequestUser): Prisma.ProjectWhereInput {
    if (actor.capabilities.includes('project.read.all')) return {};
    return this.ownFilter(actor);
  }

  private ownFilter(actor: RequestUser): Prisma.ProjectWhereInput {
    return {
      OR: [{ managerId: actor.id }, { members: { some: { userId: actor.id } } }],
    };
  }

  /**
   * An archived project can still be opened by anyone who could see it
   * before — its notes, files and closed tickets are often the reason to go
   * back to it — but nothing on it changes. Writers leave `allowArchived`
   * unset; only reads pass it. Who may see the money is a separate question,
   * answered by `withMoneyVisibility`.
   */
  private async loadVisible(
    id: string,
    actor: RequestUser,
    options: { allowArchived?: boolean } = {},
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id, ...(options.allowArchived ? {} : { deletedAt: null }) },
      ...projectShape,
    });
    if (!project) throw new NotFoundException('That project does not exist.');

    if (!actor.capabilities.includes('project.read.all')) {
      const mine =
        project.managerId === actor.id ||
        project.members.some((member) => member.user.id === actor.id);
      if (!mine) {
        // Same answer as a missing project, so the list of what exists is not
        // discoverable by anyone outside it.
        throw new NotFoundException('That project does not exist.');
      }
    }

    return project;
  }

  private assertDatesMakeSense(
    start: string,
    plannedEnd: string,
    revisedEnd: string | null | undefined,
  ): void {
    const startAt = new Date(start).getTime();
    const plannedAt = new Date(plannedEnd).getTime();

    if (plannedAt < startAt) {
      throw new BadRequestException('The planned end date cannot be before the start date.');
    }
    if (revisedEnd) {
      if (new Date(revisedEnd).getTime() < startAt) {
        throw new BadRequestException('The revised end date cannot be before the start date.');
      }
    }
  }

  private async assertReferencesExist(
    clientId?: string,
    managerId?: string,
    teamId?: string,
    tagIds?: string[],
  ): Promise<void> {
    if (clientId) {
      const client = await this.prisma.client.count({
        where: { id: clientId, deletedAt: null },
      });
      if (!client) throw new BadRequestException('That client no longer exists.');
    }

    if (managerId) {
      const manager = await this.prisma.user.findFirst({
        where: { id: managerId, deletedAt: null, isActive: true },
        select: { role: true },
      });
      if (!manager) throw new BadRequestException('That manager no longer exists.');
      if (manager.role === 'MEMBER' || manager.role === 'FINANCE') {
        throw new ForbiddenException('Only an admin or a manager can run a project.');
      }
    }

    if (teamId) {
      const team = await this.prisma.team.count({ where: { id: teamId, deletedAt: null } });
      if (!team) throw new BadRequestException('That team no longer exists.');
    }

    if (tagIds?.length) {
      const unique = [...new Set(tagIds)];
      const found = await this.prisma.tag.count({ where: { id: { in: unique } } });
      if (found !== unique.length) throw new BadRequestException('One of those tags no longer exists.');
    }
  }

  private async assertUserExists(userId?: string | null): Promise<void> {
    if (!userId) return;
    const found = await this.prisma.user.count({
      where: { id: userId, deletedAt: null },
    });
    if (!found) throw new BadRequestException('That person no longer exists.');
  }

  /**
   * AZK-0001, AZK-0002, … Sequential, so codes read in creation order.
   *
   * The floor is the total number of projects ever created, not just the
   * highest code in use. Without that, renaming AZK-0001 to something else
   * frees the number and the next project is handed AZK-0001 again — and these
   * codes end up on invoices and in tickets, where a repeat would point at two
   * different projects.
   */
  private async nextCode(): Promise<string> {
    const prefix = process.env.PROJECT_CODE_PREFIX ?? 'AZK';

    const [codes, everCreated] = await Promise.all([
      this.prisma.project.findMany({
        where: { code: { startsWith: `${prefix}-` } },
        select: { code: true },
      }),
      this.prisma.project.count(),
    ]);

    const highest = codes.reduce((max, { code }) => {
      const n = Number.parseInt(code.slice(prefix.length + 1), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, everCreated);

    return `${prefix}-${String(highest + 1).padStart(4, '0')}`;
  }
}

/** The manager is always on their own project, and always as LEAD. */
function dedupeMembers(
  members: { userId: string; role?: string }[] | undefined,
  managerId: string,
): { userId: string; role: string }[] {
  const byUser = new Map<string, string>();
  for (const member of members ?? []) {
    byUser.set(member.userId, member.role ?? 'MEMBER');
  }
  byUser.set(managerId, 'LEAD');

  return [...byUser.entries()].map(([userId, role]) => ({ userId, role }));
}

/**
 * What a manager wants at the top: things that are late, then things that are
 * close, then everything else.
 */
function byUrgency(a: ProjectSummary, b: ProjectSummary): number {
  const rank: Record<string, number> = {
    DELAYED: 0,
    AT_RISK: 1,
    ON_TRACK: 2,
    ON_HOLD: 3,
    CLOSED: 4,
  };
  const byHealth = (rank[a.health] ?? 9) - (rank[b.health] ?? 9);
  if (byHealth !== 0) return byHealth;

  const aDue = a.nextMilestone?.dueDate ?? a.revisedEndDate ?? a.plannedEndDate;
  const bDue = b.nextMilestone?.dueDate ?? b.revisedEndDate ?? b.plannedEndDate;
  return aDue.localeCompare(bDue);
}

/** Said the same way wherever a write lands on an archived project. */
function assertNotArchived(project: { deletedAt: Date | null }): void {
  if (project.deletedAt) {
    throw new ForbiddenException(
      'That project is archived, so its record cannot be changed.',
    );
  }
}
