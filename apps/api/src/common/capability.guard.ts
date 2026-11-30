import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Capability } from '@pm-desk/types';

import {
  ALLOW_PASSWORD_CHANGE_KEY,
  CAPABILITIES_KEY,
  IS_PUBLIC_KEY,
} from './decorators';
import type { RequestUser } from './request-user';

@Injectable()
export class CapabilityGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const user: RequestUser | undefined = context.switchToHttp().getRequest().user;
    if (!user) return false;

    // A temporary password gets you exactly one place: the change-password form.
    if (user.mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(
        ALLOW_PASSWORD_CHANGE_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!allowed) {
        throw new ForbiddenException('Set a new password before continuing.');
      }
    }

    const required = this.reflector.getAllAndOverride<Capability[]>(CAPABILITIES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const missing = required.filter((cap) => !user.capabilities.includes(cap));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Your role does not allow this (${missing.join(', ')}).`,
      );
    }

    return true;
  }
}
