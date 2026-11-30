import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AgeBucketKey,
  IntakeChannel,
  Priority,
  TicketCategory,
  TicketCounts,
  TicketSource,
  TicketStatus,
  TicketSummary,
} from '@pm-desk/types';
import {
  CLOSED_TICKET_STATUSES,
  ageBucketFor,
  isIntakeChannel,
  isPriority,
  isTicketCategory,
  isTicketOpen,
  isTicketSource,
  isTicketStatus,
} from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateTicketDto, ListTicketsQueryDto, UpdateTicketDto } from './dto';

const ticketShape = {
  include: {
    project: { select: { id: true, code: true, name: true, client: { select: { id: true, name: true } } } },
    raisedBy: { select: { id: true, name: true } },
    reportedByContact: { select: { id: true, name: true } },
    assignee: { select: { id: true, name: true } },
    milestone: { select: { id: true, title: true } },
  },
} satisfies Prisma.TicketDefaultArgs;

type TicketRow = Prisma.TicketGetPayload<typeof ticketShape>;

const DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListTicketsQueryDto, actor: RequestUser): Promise<TicketSummary[]> {
    const bucket = query.bucket ?? 'open';
    /**
     * Tickets on an archived project are deliberately still listed. A project
     * can only be archived once its tickets are closed, so they never clutter
     * the open queue — but they stay findable, which is the whole point of
     * keeping an archive.
     */
    const where: Prisma.TicketWhereInput = { deletedAt: null };
    const and: Prisma.TicketWhereInput[] = [this.visibilityFilter(actor)];

    if (query.status) where.status = query.status;
    else if (bucket === 'open') where.status = { notIn: [...CLOSED_TICKET_STATUSES] };
    else if (bucket === 'closed') where.status = { in: [...CLOSED_TICKET_STATUSES] };

    if (query.projectId) where.projectId = query.projectId;
    if (query.source) where.source = query.source;
    if (query.priority) where.priority = query.priority;
    if (query.category) where.category = query.category;
    if (query.mine === 'true') where.assigneeId = actor.id;
    if (query.unassigned === 'true') where.assigneeId = null;

    if (query.search) {
      and.push({
        OR: [
          { title: { contains: query.search } },
          { description: { contains: query.search } },
          { originalMessage: { contains: query.search } },
          { project: { code: { contains: query.search } } },
          { project: { name: { contains: query.search } } },
        ],
      });
    }

    where.AND = and;

    const tickets = await this.prisma.ticket.findMany({ where, ...ticketShape });
    const now = new Date();

    return tickets.map((ticket) => toSummary(ticket, now)).sort(byUrgency);
  }

  async counts(actor: RequestUser): Promise<TicketCounts> {
    const open = await this.prisma.ticket.findMany({
      where: {
        deletedAt: null,
        status: { notIn: [...CLOSED_TICKET_STATUSES] },
        AND: [this.visibilityFilter(actor)],
      },
      ...ticketShape,
    });

    const now = new Date();
    const summaries = open.map((ticket) => toSummary(ticket, now));
    const inBucket = (key: AgeBucketKey) =>
      summaries.filter((ticket) => ticket.ageBucket === key).length;

    return {
      open: summaries.length,
      fresh: inBucket('fresh'),
      aging: inBucket('aging'),
      stale: inBucket('stale'),
      fromClient: summaries.filter((ticket) => ticket.source === 'CLIENT').length,
      unassigned: summaries.filter((ticket) => ticket.assignee === null).length,
    };
  }

  async findOne(id: string, actor: RequestUser): Promise<TicketSummary> {
    return toSummary(await this.loadVisible(id, actor));
  }

  async create(
    dto: CreateTicketDto,
    actor: RequestUser,
    request: Request,
  ): Promise<TicketSummary> {
    const project = await this.loadVisibleProject(dto.projectId, actor);
    const source = dto.source ?? 'TEAM';

    /**
     * Logging on a client's behalf is its own permission. A team member can
     * raise their own tickets, but putting words in a client's mouth — and
     * backdating when they said them — is a manager's job.
     */
    if (source === 'CLIENT' && !actor.capabilities.includes('ticket.log_for_client')) {
      throw new ForbiddenException(
        'Only a manager or admin can log a request on a client’s behalf.',
      );
    }

    if (source === 'CLIENT' && !dto.reportedByContactId) {
      throw new BadRequestException('Choose which client contact asked for this.');
    }

    if (dto.reportedByContactId) {
      const contact = await this.prisma.clientContact.findFirst({
        where: { id: dto.reportedByContactId, clientId: project.clientId },
        select: { id: true },
      });
      if (!contact) {
        throw new BadRequestException('That contact does not belong to this project’s client.');
      }
    }

    await this.assertAssignable(dto.assigneeId, dto.milestoneId, project.id);

    const reportedAt = dto.reportedAt ? new Date(dto.reportedAt) : new Date();
    if (reportedAt.getTime() > Date.now() + 60_000) {
      throw new BadRequestException('A ticket cannot have been reported in the future.');
    }

    // Per-project counter. Computed from the highest existing sequence so a
    // deleted ticket never causes a number to be handed out twice.
    const highest = await this.prisma.ticket.aggregate({
      where: { projectId: project.id },
      _max: { sequence: true },
    });

    const ticket = await this.prisma.ticket.create({
      data: {
        projectId: project.id,
        sequence: (highest._max.sequence ?? 0) + 1,
        title: dto.title,
        description: dto.description?.trim() || null,
        // Stored exactly as pasted — not trimmed. Indentation can carry
        // meaning in a pasted list, and "kept word for word" has to mean it.
        // A message that is only whitespace is treated as none at all.
        originalMessage: dto.originalMessage?.trim() ? dto.originalMessage : null,
        source,
        category: dto.category ?? 'BUG',
        priority: dto.priority ?? 'P3',
        status: dto.assigneeId ? 'ASSIGNED' : 'NEW',
        intakeChannel: dto.intakeChannel ?? (source === 'CLIENT' ? 'WHATSAPP' : 'APP'),
        raisedById: actor.id,
        reportedByContactId: dto.reportedByContactId || null,
        assigneeId: dto.assigneeId || null,
        milestoneId: dto.milestoneId || null,
        reportedAt,
        billable: dto.billable ?? false,
        minutesSpent: dto.minutesSpent ?? 0,
      },
      ...ticketShape,
    });

    const summary = toSummary(ticket);
    await this.audit.record({
      actorId: actor.id,
      action: source === 'CLIENT' ? 'ticket.log_for_client' : 'ticket.create',
      entity: 'Ticket',
      entityId: ticket.id,
      summary:
        source === 'CLIENT'
          ? `${actor.name} logged ${summary.number} for ${summary.reportedByContact?.name ?? 'the client'} via ${summary.intakeChannel.toLowerCase()}`
          : `${actor.name} raised ${summary.number}`,
      metadata: { projectId: project.id, source, reportedAt: reportedAt.toISOString() },
      request,
    });

    return summary;
  }

  async update(
    id: string,
    dto: UpdateTicketDto,
    actor: RequestUser,
    request: Request,
  ): Promise<TicketSummary> {
    const existing = await this.loadVisible(id, actor);
    const previousStatus = safeStatus(existing.status);
    const nextStatus = dto.status ?? previousStatus;

    if (
      CLOSED_TICKET_STATUSES.includes(nextStatus) &&
      !actor.capabilities.includes('ticket.close')
    ) {
      throw new ForbiddenException('Only a manager or admin can resolve or close a ticket.');
    }

    /**
     * A client asked for this, so closing it without a word about what was
     * done leaves nothing to tell them. Internal tickets are not held to it —
     * the team already knows.
     */
    if (
      CLOSED_TICKET_STATUSES.includes(nextStatus) &&
      !CLOSED_TICKET_STATUSES.includes(previousStatus) &&
      existing.source === 'CLIENT'
    ) {
      const notes = dto.resolutionNotes ?? existing.resolutionNotes;
      if (!notes?.trim()) {
        throw new BadRequestException(
          'Say what was done before closing a client request — they will be told this.',
        );
      }
    }

    await this.assertAssignable(dto.assigneeId, dto.milestoneId, existing.projectId);

    const now = new Date();
    const becameClosed =
      CLOSED_TICKET_STATUSES.includes(nextStatus) &&
      !CLOSED_TICKET_STATUSES.includes(previousStatus);
    const reopened =
      !CLOSED_TICKET_STATUSES.includes(nextStatus) &&
      CLOSED_TICKET_STATUSES.includes(previousStatus);

    const ticket = await this.prisma.ticket.update({
      where: { id },
      data: {
        title: dto.title ?? undefined,
        description:
          dto.description !== undefined ? dto.description.trim() || null : undefined,
        category: dto.category ?? undefined,
        priority: dto.priority ?? undefined,
        status: dto.status ?? undefined,
        assigneeId: dto.assigneeId !== undefined ? dto.assigneeId || null : undefined,
        milestoneId: dto.milestoneId !== undefined ? dto.milestoneId || null : undefined,
        resolutionNotes:
          dto.resolutionNotes !== undefined ? dto.resolutionNotes.trim() || null : undefined,
        billable: dto.billable ?? undefined,
        minutesSpent: dto.minutesSpent ?? undefined,
        // Kept in step with the status so nothing has to be remembered twice.
        firstResponseAt:
          existing.firstResponseAt === null && previousStatus === 'NEW' && dto.status
            ? now
            : undefined,
        resolvedAt: becameClosed ? now : reopened ? null : undefined,
        closedAt: nextStatus === 'CLOSED' ? now : reopened ? null : undefined,
        closedById: becameClosed ? actor.id : reopened ? null : undefined,
        reopenCount: reopened ? { increment: 1 } : undefined,
      },
      ...ticketShape,
    });

    const summary = toSummary(ticket);
    await this.audit.record({
      actorId: actor.id,
      action: becameClosed ? 'ticket.close' : reopened ? 'ticket.reopen' : 'ticket.update',
      entity: 'Ticket',
      entityId: id,
      summary: becameClosed
        ? `${actor.name} marked ${summary.number} ${nextStatus.toLowerCase()}`
        : reopened
          ? `${actor.name} reopened ${summary.number}`
          : `${actor.name} updated ${summary.number}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return summary;
  }

  async remove(id: string, actor: RequestUser, request: Request): Promise<void> {
    const ticket = await this.loadVisible(id, actor);

    await this.prisma.ticket.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.record({
      actorId: actor.id,
      action: 'ticket.delete',
      entity: 'Ticket',
      entityId: id,
      summary: `${actor.name} removed ${numberFor(ticket)}`,
      request,
    });
  }

  // --- internals ---------------------------------------------------------

  /** Tickets inherit project visibility: you see them on projects you are on. */
  private visibilityFilter(actor: RequestUser): Prisma.TicketWhereInput {
    if (actor.capabilities.includes('project.read.all')) return {};
    return {
      project: {
        OR: [{ managerId: actor.id }, { members: { some: { userId: actor.id } } }],
      },
    };
  }

  private async loadVisible(id: string, actor: RequestUser): Promise<TicketRow> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id, deletedAt: null },
      ...ticketShape,
    });
    if (!ticket) throw new NotFoundException('That ticket does not exist.');

    // Archived projects are allowed here: their tickets stay in the lists, so
    // opening one by its link has to work too.
    await this.loadVisibleProject(ticket.projectId, actor, { allowArchived: true });
    return ticket;
  }

  private async loadVisibleProject(
    projectId: string,
    actor: RequestUser,
    options: { allowArchived?: boolean } = {},
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...(options.allowArchived ? {} : { deletedAt: null }) },
      select: {
        id: true,
        clientId: true,
        managerId: true,
        members: { select: { userId: true } },
      },
    });
    if (!project) throw new NotFoundException('That project does not exist.');

    if (!actor.capabilities.includes('project.read.all')) {
      const mine =
        project.managerId === actor.id ||
        project.members.some((member) => member.userId === actor.id);
      // Same answer as a missing project, so what exists stays undiscoverable.
      if (!mine) throw new NotFoundException('That project does not exist.');
    }

    return project;
  }

  private async assertAssignable(
    assigneeId: string | null | undefined,
    milestoneId: string | null | undefined,
    projectId: string,
  ): Promise<void> {
    if (assigneeId) {
      const user = await this.prisma.user.count({
        where: { id: assigneeId, deletedAt: null, isActive: true },
      });
      if (!user) throw new BadRequestException('That person is no longer active.');
    }

    if (milestoneId) {
      const milestone = await this.prisma.milestone.count({
        where: { id: milestoneId, projectId },
      });
      if (!milestone) {
        throw new BadRequestException('That milestone is not on this project.');
      }
    }
  }
}

function numberFor(ticket: TicketRow): string {
  return `${ticket.project.code}-T${String(ticket.sequence).padStart(3, '0')}`;
}

const safeStatus = (value: string): TicketStatus => (isTicketStatus(value) ? value : 'NEW');

function toSummary(ticket: TicketRow, now = new Date()): TicketSummary {
  const status = safeStatus(ticket.status);
  const open = isTicketOpen(status);

  // Measured from when the client raised it, not when it was typed in — and
  // frozen at resolution, so a closed ticket does not keep ageing.
  const until = open ? now.getTime() : (ticket.resolvedAt ?? ticket.closedAt ?? now).getTime();
  const ageDays = Math.max(0, Math.floor((until - ticket.reportedAt.getTime()) / DAY));

  return {
    id: ticket.id,
    number: numberFor(ticket),
    sequence: ticket.sequence,
    project: {
      id: ticket.project.id,
      code: ticket.project.code,
      name: ticket.project.name,
    },
    client: ticket.project.client,
    title: ticket.title,
    description: ticket.description,
    originalMessage: ticket.originalMessage,
    source: (isTicketSource(ticket.source) ? ticket.source : 'TEAM') as TicketSource,
    category: (isTicketCategory(ticket.category) ? ticket.category : 'BUG') as TicketCategory,
    priority: (isPriority(ticket.priority) ? ticket.priority : 'P3') as Priority,
    status,
    intakeChannel: (isIntakeChannel(ticket.intakeChannel)
      ? ticket.intakeChannel
      : 'APP') as IntakeChannel,
    raisedBy: ticket.raisedBy,
    reportedByContact: ticket.reportedByContact,
    assignee: ticket.assignee,
    milestone: ticket.milestone,
    reportedAt: ticket.reportedAt.toISOString(),
    firstResponseAt: ticket.firstResponseAt?.toISOString() ?? null,
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    closedAt: ticket.closedAt?.toISOString() ?? null,
    resolutionNotes: ticket.resolutionNotes,
    reopenCount: ticket.reopenCount,
    billable: ticket.billable,
    minutesSpent: ticket.minutesSpent,
    ageDays,
    ageBucket: ageBucketFor(ageDays),
    isOpen: open,
    createdAt: ticket.createdAt.toISOString(),
  };
}

/** Oldest and most urgent first — what a manager scans a queue for. */
function byUrgency(a: TicketSummary, b: TicketSummary): number {
  if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;

  const priority = a.priority.localeCompare(b.priority);
  if (priority !== 0) return priority;

  return b.ageDays - a.ageDays;
}
