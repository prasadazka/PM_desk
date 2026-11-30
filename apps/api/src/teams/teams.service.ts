import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TeamSummary } from '@pm-desk/types';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateTeamDto, UpdateTeamDto } from './dto';

const teamShape = {
  include: {
    lead: { select: { id: true, name: true } },
    _count: { select: { members: true } },
  },
} as const;

type TeamRow = {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
  lead: { id: string; name: string } | null;
  _count: { members: number };
};

function toSummary(team: TeamRow): TeamSummary {
  return {
    id: team.id,
    name: team.name,
    description: team.description,
    memberCount: team._count.members,
    lead: team.lead,
    createdAt: team.createdAt.toISOString(),
  };
}

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<TeamSummary[]> {
    const teams = await this.prisma.team.findMany({
      where: { deletedAt: null },
      ...teamShape,
    });

    // SQLite orders by byte value, which puts every capital ahead of every
    // lower-case letter — "QA" before "design". Sorting here instead.
    return teams
      .map(toSummary)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async findOne(id: string) {
    const team = await this.prisma.team.findFirst({
      where: { id, deletedAt: null },
      include: {
        lead: { select: { id: true, name: true } },
        members: {
          where: { user: { deletedAt: null } },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
                designation: true,
                isActive: true,
              },
            },
          },
          orderBy: { user: { name: 'asc' } },
        },
      },
    });
    if (!team) throw new NotFoundException('That team does not exist.');

    return {
      id: team.id,
      name: team.name,
      description: team.description,
      createdAt: team.createdAt.toISOString(),
      lead: team.lead,
      members: team.members.map((member) => ({
        ...member.user,
        isLead: member.isLead,
      })),
    };
  }

  async create(
    dto: CreateTeamDto,
    actor: RequestUser,
    request: Request,
  ): Promise<TeamSummary> {
    await this.assertNameIsFree(dto.name);
    await this.assertUsersExist([...(dto.memberIds ?? []), ...(dto.leadId ? [dto.leadId] : [])]);

    const memberIds = new Set(dto.memberIds ?? []);
    // The lead is always a member of their own team.
    if (dto.leadId) memberIds.add(dto.leadId);

    const team = await this.prisma.team.create({
      data: {
        name: dto.name,
        description: dto.description?.trim() || null,
        leadId: dto.leadId ?? null,
        members: {
          create: [...memberIds].map((userId) => ({
            userId,
            isLead: userId === dto.leadId,
          })),
        },
      },
      ...teamShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'team.create',
      entity: 'Team',
      entityId: team.id,
      summary: `${actor.name} created the team ${team.name}`,
      metadata: { memberIds: [...memberIds] },
      request,
    });

    return toSummary(team);
  }

  async update(
    id: string,
    dto: UpdateTeamDto,
    actor: RequestUser,
    request: Request,
  ): Promise<TeamSummary> {
    const existing = await this.prisma.team.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!existing) throw new NotFoundException('That team does not exist.');

    if (dto.name && dto.name.toLowerCase() !== existing.name.toLowerCase()) {
      await this.assertNameIsFree(dto.name, id);
    }

    await this.assertUsersExist([...(dto.memberIds ?? []), ...(dto.leadId ? [dto.leadId] : [])]);

    let memberWrite: { deleteMany: object; create: { userId: string; isLead: boolean }[] } | undefined;
    if (dto.memberIds) {
      const memberIds = new Set(dto.memberIds);
      if (dto.leadId) memberIds.add(dto.leadId);
      memberWrite = {
        deleteMany: {},
        create: [...memberIds].map((userId) => ({
          userId,
          isLead: userId === dto.leadId,
        })),
      };
    }

    const team = await this.prisma.team.update({
      where: { id },
      data: {
        name: dto.name ?? undefined,
        description:
          dto.description !== undefined ? dto.description.trim() || null : undefined,
        leadId: dto.leadId !== undefined ? dto.leadId : undefined,
        members: memberWrite,
      },
      ...teamShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'team.update',
      entity: 'Team',
      entityId: id,
      summary: `${actor.name} updated the team ${team.name}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return toSummary(team);
  }

  /** Soft delete — the team disappears from lists but history still resolves. */
  async archive(id: string, actor: RequestUser, request: Request): Promise<void> {
    const team = await this.prisma.team.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!team) throw new NotFoundException('That team does not exist.');

    // `name` is unique across the whole table, so an archived team would keep
    // holding its name for ever and a later team of the same name would die on
    // the constraint. Stamping the id into it frees the name for reuse; the
    // original is preserved in the audit entry below.
    await this.prisma.team.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        leadId: null,
        name: `${team.name} (archived ${id.slice(-6)})`,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'team.archive',
      entity: 'Team',
      entityId: id,
      summary: `${actor.name} archived the team ${team.name}`,
      request,
    });
  }

  /**
   * Case-insensitive, because "design" and "Design" are the same team to
   * everyone except a byte comparison. Prisma's `mode: 'insensitive'` is not
   * available on SQLite, and at a few dozen teams comparing in memory is
   * cheaper than the raw query it would take.
   */
  private async assertNameIsFree(name: string, exceptId?: string): Promise<void> {
    const wanted = name.trim().toLowerCase();
    const existing = await this.prisma.team.findMany({
      where: { deletedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { name: true },
    });

    if (existing.some((team) => team.name.toLowerCase() === wanted)) {
      throw new ConflictException('A team with that name already exists.');
    }
  }

  private async assertUsersExist(userIds: string[]): Promise<void> {
    if (!userIds.length) return;
    const unique = [...new Set(userIds)];
    const found = await this.prisma.user.count({
      where: { id: { in: unique }, deletedAt: null },
    });
    if (found !== unique.length) {
      throw new BadRequestException('One of those users no longer exists.');
    }
  }
}
