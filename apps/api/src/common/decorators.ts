import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Capability } from '@pm-desk/types';

import type { RequestUser } from './request-user';

export const IS_PUBLIC_KEY = 'pmdesk:isPublic';
export const CAPABILITIES_KEY = 'pmdesk:capabilities';
export const ALLOW_PASSWORD_CHANGE_KEY = 'pmdesk:allowPasswordChange';

/** Opts a route out of authentication entirely. Used only by login and refresh. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Requires every listed capability. This is the only permission check in the
 * codebase — controllers never compare roles by hand.
 */
export const RequireCapabilities = (...capabilities: Capability[]) =>
  SetMetadata(CAPABILITIES_KEY, capabilities);

/**
 * A user with `mustChangePassword` set is blocked from every route except the
 * handful marked with this, so a temporary password cannot be used to work.
 */
export const AllowWithPendingPasswordChange = () =>
  SetMetadata(ALLOW_PASSWORD_CHANGE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestUser => {
    return ctx.switchToHttp().getRequest().user as RequestUser;
  },
);
