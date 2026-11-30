import { createHash, randomBytes } from 'node:crypto';

import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AccessTokenPayload, AuthUser, LoginResponse } from '@pm-desk/types';
import type { Request } from 'express';

import { AuditService, clientIp } from '../common/audit.service';
import { hashPassword, verifyPassword } from '../common/password';
import { toAuthUser, userWithTeams } from '../common/user-mapper';
import { PrismaService } from '../prisma/prisma.service';
import type { ChangePasswordDto, LoginDto } from './dto';

export const REFRESH_COOKIE = 'pmd_rt';

/** Deliberately identical for unknown email and wrong password. */
const BAD_CREDENTIALS = 'Email or password is incorrect.';

/**
 * A bcrypt hash of a value nobody knows. Compared against when the email does
 * not exist, so a missing account takes the same time as a wrong password and
 * cannot be probed by timing.
 */
const DUMMY_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKcEe.0000000000000000000000000000000000';

export interface SessionResult {
  response: LoginResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
  /** The stored row for this token, so a rotation can point at its successor. */
  tokenId: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async login(dto: LoginDto, request: Request): Promise<SessionResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      ...userWithTeams,
    });

    if (!user) {
      await verifyPassword(dto.password, DUMMY_HASH);
      await this.audit.record({
        action: 'auth.login_failed',
        entity: 'User',
        summary: `Sign-in attempt for unknown address ${email}`,
        request,
      });
      throw new UnauthorizedException(BAD_CREDENTIALS);
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      throw new UnauthorizedException(
        `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      );
    }

    const passwordOk = await verifyPassword(dto.password, user.passwordHash);
    if (!passwordOk) {
      await this.registerFailedAttempt(user.id, user.failedLoginCount, request, email);
      throw new UnauthorizedException(BAD_CREDENTIALS);
    }

    if (!user.isActive) {
      // Checked after the password so a deactivated account cannot be
      // distinguished from a wrong password by anyone who does not hold it.
      await this.audit.record({
        actorId: user.id,
        action: 'auth.login_blocked',
        entity: 'User',
        entityId: user.id,
        summary: 'Sign-in blocked: account is deactivated',
        request,
      });
      throw new ForbiddenException(
        'This account has been deactivated. Ask an admin to restore it.',
      );
    }

    const refreshed = await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
      ...userWithTeams,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'auth.login',
      entity: 'User',
      entityId: user.id,
      summary: `${user.name} signed in`,
      request,
    });

    return this.startSession(refreshed, request);
  }

  async refresh(rawToken: string | undefined, request: Request): Promise<SessionResult> {
    if (!rawToken) throw new UnauthorizedException('Your session has expired.');

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      include: { user: { include: userWithTeams.include } },
    });

    if (!stored) throw new UnauthorizedException('Your session has expired.');

    if (stored.revokedAt) {
      const sinceRotation = Date.now() - stored.revokedAt.getTime();

      /**
       * A token presented just after it was rotated is almost always a race,
       * not theft: two tabs waking together, or a component mounting twice.
       * Treating that as a breach signs honest people out at random, which is
       * exactly the "unexplained sign-out" this grace window removes.
       *
       * Outside the window the old reading stands — a replay that late is a
       * leaked cookie, and every session goes.
       */
      if (sinceRotation <= this.refreshGraceMs) {
        await this.audit.record({
          actorId: stored.userId,
          action: 'auth.refresh_race',
          entity: 'User',
          entityId: stored.userId,
          summary: `A refresh token was presented ${sinceRotation}ms after rotation; treated as a race`,
          request,
        });
        // Fall through and issue a fresh session below.
      } else {
        await this.revokeAllForUser(stored.userId);
        await this.audit.record({
          actorId: stored.userId,
          action: 'auth.refresh_reuse',
          entity: 'User',
          entityId: stored.userId,
          summary: `An already-rotated refresh token was replayed after ${Math.round(
            sinceRotation / 1000,
          )}s; all sessions revoked`,
          request,
        });
        throw new UnauthorizedException('Your session has expired. Sign in again.');
      }
    }

    if (stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Your session has expired.');
    }
    if (!stored.user.isActive || stored.user.deletedAt) {
      await this.revokeAllForUser(stored.userId);
      throw new UnauthorizedException('This account is no longer active.');
    }

    const next = await this.startSession(stored.user, request);
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: {
        // Left alone on a race so the grace window is measured from the first
        // rotation, not extended by every retry.
        revokedAt: stored.revokedAt ?? new Date(),
        replacedById: next.tokenId,
      },
    });

    return next;
  }

  async logout(rawToken: string | undefined, actorId: string | null, request: Request) {
    if (rawToken) {
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash: sha256(rawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (actorId) {
      await this.audit.record({
        actorId,
        action: 'auth.logout',
        entity: 'User',
        entityId: actorId,
        summary: 'Signed out',
        request,
      });
    }
  }

  /**
   * Changing a password bumps `tokenVersion`, which invalidates every access
   * token already out there — including the caller's. So a fresh session is
   * issued in the same response and the client swaps its token in place.
   */
  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    request: Request,
  ): Promise<SessionResult> {
    const user = await this.prisma.user.findFirstOrThrow({
      where: { id: userId, deletedAt: null },
      ...userWithTeams,
    });

    const currentOk = await verifyPassword(dto.currentPassword, user.passwordHash);
    if (!currentOk) {
      throw new UnauthorizedException('Your current password is incorrect.');
    }
    if (await verifyPassword(dto.newPassword, user.passwordHash)) {
      throw new ForbiddenException('Choose a password you have not used here before.');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await hashPassword(dto.newPassword),
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
      },
      ...userWithTeams,
    });

    await this.revokeAllForUser(userId);
    await this.audit.record({
      actorId: userId,
      action: 'auth.password_change',
      entity: 'User',
      entityId: userId,
      summary: `${user.name} changed their password`,
      request,
    });

    return this.startSession(updated, request);
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findFirstOrThrow({
      where: { id: userId, deletedAt: null },
      ...userWithTeams,
    });
    return toAuthUser(user);
  }

  get refreshCookieMaxAgeMs(): number {
    return this.refreshTtlDays * 24 * 60 * 60 * 1000;
  }

  // --- internals ---------------------------------------------------------

  private get refreshTtlDays(): number {
    return Number(this.config.get('REFRESH_TOKEN_TTL_DAYS') ?? 30);
  }

  private get accessTtl(): string {
    return this.config.get<string>('ACCESS_TOKEN_TTL') ?? '15m';
  }

  /** How long after rotation a repeat presentation counts as a race. */
  private get refreshGraceMs(): number {
    return Number(this.config.get('REFRESH_GRACE_MS') ?? 15_000);
  }

  private async startSession(
    user: Parameters<typeof toAuthUser>[0] & { tokenVersion: number },
    request: Request,
  ): Promise<SessionResult> {
    const authUser = toAuthUser(user);
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      role: authUser.role,
      tv: user.tokenVersion,
    };

    const accessToken = await this.jwt.signAsync(payload, { expiresIn: this.accessTtl });
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshExpiresAt = new Date(Date.now() + this.refreshCookieMaxAgeMs);

    const stored = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        expiresAt: refreshExpiresAt,
        userAgent: request.get('user-agent')?.slice(0, 255) ?? null,
        ip: clientIp(request),
      },
      select: { id: true },
    });

    return {
      response: {
        accessToken,
        expiresIn: ttlToSeconds(this.accessTtl),
        user: authUser,
      },
      refreshToken,
      refreshExpiresAt,
      tokenId: stored.id,
    };
  }

  private async registerFailedAttempt(
    userId: string,
    currentCount: number,
    request: Request,
    email: string,
  ): Promise<void> {
    const max = Number(this.config.get('MAX_FAILED_LOGINS') ?? 5);
    const lockoutMinutes = Number(this.config.get('LOCKOUT_MINUTES') ?? 15);
    const nextCount = currentCount + 1;
    const shouldLock = nextCount >= max;

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginCount: nextCount,
        lockedUntil: shouldLock
          ? new Date(Date.now() + lockoutMinutes * 60_000)
          : null,
      },
    });

    await this.audit.record({
      actorId: userId,
      action: shouldLock ? 'auth.account_locked' : 'auth.login_failed',
      entity: 'User',
      entityId: userId,
      summary: shouldLock
        ? `Account locked for ${lockoutMinutes} minutes after ${nextCount} failed attempts`
        : `Failed sign-in for ${email} (attempt ${nextCount} of ${max})`,
      request,
    });
  }

  private async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Converts `15m` / `30s` / `2h` / `7d` into seconds, for the client's refresh timer. */
export function ttlToSeconds(ttl: string): number {
  const match = /^(\d+)([smhd])$/.exec(ttl.trim());
  if (!match) return 900;
  const value = Number(match[1]);
  const unit = match[2] as 's' | 'm' | 'h' | 'd';
  const multiplier = { s: 1, m: 60, h: 3600, d: 86_400 }[unit];
  return value * multiplier;
}
