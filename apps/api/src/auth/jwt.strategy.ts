import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { AccessTokenPayload } from '@pm-desk/types';
import { capabilitiesFor } from '@pm-desk/types';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { safeRole } from '../common/user-mapper';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  /**
   * Every request re-reads the user. That is a SQLite row read on a local file —
   * cheap — and it buys instant revocation: deactivating someone or resetting
   * their password takes effect on their next request instead of up to 15
   * minutes later.
   */
  async validate(payload: AccessTokenPayload): Promise<RequestUser> {
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        tokenVersion: true,
        mustChangePassword: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('This account is no longer active.');
    }
    if (user.tokenVersion !== payload.tv) {
      throw new UnauthorizedException('Session is no longer valid. Sign in again.');
    }

    const role = safeRole(user.role);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      capabilities: [...capabilitiesFor(role)],
      mustChangePassword: user.mustChangePassword,
    };
  }
}
