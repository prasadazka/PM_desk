import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TempCredentialResponse, UserSummary } from '@pm-desk/types';
import { ROLE_LABELS, canAssignRole } from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import { generateTemporaryPassword, hashPassword } from '../common/password';
import type { RequestUser } from '../common/request-user';
import { safeRole, toUserSummary, userWithTeams } from '../common/user-mapper';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateUserDto,
  ListUsersQueryDto,
  SetActiveDto,
  UpdateUserDto,
} from './dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListUsersQueryDto): Promise<UserSummary[]> {
    const status = query.status ?? 'active';
    const where: Prisma.UserWhereInput = { deletedAt: null };

    if (status !== 'all') where.isActive = status === 'active';
    if (query.role) where.role = query.role;
    if (query.teamId) where.teamMembers = { some: { teamId: query.teamId } };
    if (query.search) {
      // SQLite's LIKE is already case-insensitive for ASCII, so Prisma's
      // unsupported `mode: 'insensitive'` is not needed here.
      where.OR = [
        { name: { contains: query.search } },
        { email: { contains: query.search } },
        { designation: { contains: query.search } },
      ];
    }

    const users = await this.prisma.user.findMany({
      where,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      ...userWithTeams,
    });

    return users.map(toUserSummary);
  }

  async findOne(id: string): Promise<UserSummary> {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      ...userWithTeams,
    });
    if (!user) throw new NotFoundException('That user does not exist.');
    return toUserSummary(user);
  }

  /**
   * The only way an account comes into existence. The actor must be allowed to
   * hand out the requested role — `user.create` on its own lets a manager add
   * team members, not peers or admins.
   */
  async create(
    dto: CreateUserDto,
    actor: RequestUser,
    request: Request,
  ): Promise<TempCredentialResponse> {
    if (!canAssignRole(actor.role, dto.role)) {
      throw new ForbiddenException(
        `As ${ROLE_LABELS[actor.role]} you can only create ${
          ROLE_LABELS.MEMBER
        } logins. Ask an admin for anything higher.`,
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, deletedAt: true },
    });
    if (existing) {
      throw new ConflictException(
        existing.deletedAt
          ? 'An archived account already uses that email. An admin can restore it.'
          : 'That email already has an account.',
      );
    }

    await this.assertTeamsExist(dto.teamIds);

    const temporaryPassword = generateTemporaryPassword();
    const created = await this.prisma.user.create({
      data: {
        email: dto.email,
        name: dto.name,
        role: dto.role,
        designation: dto.designation?.trim() || null,
        phone: dto.phone?.trim() || null,
        passwordHash: await hashPassword(temporaryPassword),
        mustChangePassword: true,
        createdById: actor.id,
        teamMembers: dto.teamIds?.length
          ? { create: dto.teamIds.map((teamId) => ({ teamId })) }
          : undefined,
      },
      ...userWithTeams,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'user.create',
      entity: 'User',
      entityId: created.id,
      summary: `${actor.name} created a ${ROLE_LABELS[dto.role]} login for ${dto.name}`,
      metadata: { email: dto.email, role: dto.role, teamIds: dto.teamIds ?? [] },
      request,
    });

    // The plain password is returned exactly once, here. Nothing stores it.
    return { user: toUserSummary(created), temporaryPassword };
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    actor: RequestUser,
    request: Request,
  ): Promise<UserSummary> {
    const target = await this.loadManageable(id, actor);
    const nextRole = dto.role ?? safeRole(target.role);

    if (dto.role && dto.role !== safeRole(target.role)) {
      if (!canAssignRole(actor.role, dto.role)) {
        throw new ForbiddenException(
          `You cannot give someone the ${ROLE_LABELS[dto.role]} role.`,
        );
      }
      if (target.id === actor.id) {
        throw new ForbiddenException('You cannot change your own role.');
      }
      if (safeRole(target.role) === 'ADMIN') {
        await this.assertNotLastAdmin(target.id);
      }
    }

    await this.assertTeamsExist(dto.teamIds);

    const roleChanged = nextRole !== safeRole(target.role);
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        name: dto.name ?? undefined,
        role: dto.role ?? undefined,
        designation: dto.designation !== undefined ? dto.designation.trim() || null : undefined,
        phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
        // A role change rewrites the user's capabilities, so live access tokens
        // must stop being accepted.
        tokenVersion: roleChanged ? { increment: 1 } : undefined,
        teamMembers: dto.teamIds
          ? {
              deleteMany: {},
              create: dto.teamIds.map((teamId) => ({ teamId })),
            }
          : undefined,
      },
      ...userWithTeams,
    });

    await this.audit.record({
      actorId: actor.id,
      action: roleChanged ? 'user.role_change' : 'user.update',
      entity: 'User',
      entityId: id,
      summary: roleChanged
        ? `${actor.name} changed ${updated.name} from ${ROLE_LABELS[safeRole(target.role)]} to ${ROLE_LABELS[nextRole]}`
        : `${actor.name} updated ${updated.name}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return toUserSummary(updated);
  }

  async setActive(
    id: string,
    dto: SetActiveDto,
    actor: RequestUser,
    request: Request,
  ): Promise<UserSummary> {
    if (id === actor.id) {
      throw new ForbiddenException('You cannot deactivate your own account.');
    }

    const target = await this.loadManageable(id, actor);
    if (!dto.isActive && safeRole(target.role) === 'ADMIN') {
      await this.assertNotLastAdmin(id);
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        isActive: dto.isActive,
        // Deactivating has to bite immediately, not when the token expires.
        tokenVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
      },
      ...userWithTeams,
    });

    if (!dto.isActive) {
      await this.prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await this.audit.record({
      actorId: actor.id,
      action: dto.isActive ? 'user.activate' : 'user.deactivate',
      entity: 'User',
      entityId: id,
      summary: `${actor.name} ${dto.isActive ? 'restored' : 'deactivated'} ${updated.name}`,
      request,
    });

    return toUserSummary(updated);
  }

  /**
   * Issues a fresh temporary password and forces a change at next sign-in. Used
   * when someone is locked out or has forgotten their password — there is no
   * self-service reset, because there is no mail server yet.
   */
  async resetPassword(
    id: string,
    actor: RequestUser,
    request: Request,
  ): Promise<TempCredentialResponse> {
    const target = await this.loadManageable(id, actor);

    const temporaryPassword = generateTemporaryPassword();
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        passwordHash: await hashPassword(temporaryPassword),
        mustChangePassword: true,
        tokenVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
      },
      ...userWithTeams,
    });

    await this.prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'user.password_reset',
      entity: 'User',
      entityId: id,
      summary: `${actor.name} reset the password for ${target.name}`,
      request,
    });

    return { user: toUserSummary(updated), temporaryPassword };
  }

  /** Clears a lockout without touching the password. */
  async unlock(id: string, actor: RequestUser, request: Request): Promise<UserSummary> {
    const target = await this.loadManageable(id, actor);
    const updated = await this.prisma.user.update({
      where: { id },
      data: { failedLoginCount: 0, lockedUntil: null },
      ...userWithTeams,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'user.unlock',
      entity: 'User',
      entityId: id,
      summary: `${actor.name} cleared the lockout on ${target.name}`,
      request,
    });

    return toUserSummary(updated);
  }

  // --- internals ---------------------------------------------------------

  /**
   * Loads a user and checks the actor is allowed to act on them at all. A
   * manager may only touch accounts whose role they could have created, which
   * keeps them away from admins, finance and each other.
   */
  private async loadManageable(id: string, actor: RequestUser) {
    const target = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      ...userWithTeams,
    });
    if (!target) throw new NotFoundException('That user does not exist.');

    const targetRole = safeRole(target.role);
    if (target.id !== actor.id && !canAssignRole(actor.role, targetRole)) {
      const label = ROLE_LABELS[targetRole];
      throw new ForbiddenException(
        `You cannot manage ${/^[AEIOU]/i.test(label) ? 'an' : 'a'} ${label} account.`,
      );
    }
    return target;
  }

  private async assertTeamsExist(teamIds?: string[]): Promise<void> {
    if (!teamIds?.length) return;
    const unique = [...new Set(teamIds)];
    const found = await this.prisma.team.count({
      where: { id: { in: unique }, deletedAt: null },
    });
    if (found !== unique.length) {
      throw new BadRequestException('One of those teams no longer exists.');
    }
  }

  /** Stops the instance being left with nobody who can administer it. */
  private async assertNotLastAdmin(excludeId: string): Promise<void> {
    const others = await this.prisma.user.count({
      where: {
        role: 'ADMIN',
        isActive: true,
        deletedAt: null,
        id: { not: excludeId },
      },
    });
    if (others === 0) {
      throw new ForbiddenException(
        'This is the only active admin. Promote someone else first.',
      );
    }
  }
}
