import type { Role } from './rbac';

export interface UserSummary {
  id: string;
  email: string;
  name: string;
  role: Role;
  designation: string | null;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  /** Set while the account is locked out after repeated failed sign-ins. */
  lockedUntil: string | null;
  failedLoginCount: number;
  lastLoginAt: string | null;
  createdAt: string;
  teams: { id: string; name: string; isLead: boolean }[];
}

export interface TeamSummary {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  lead: { id: string; name: string } | null;
  createdAt: string;
}

/**
 * Returned once, when an account is created or its password is reset. The
 * temporary password is never stored in readable form and never shown again —
 * the manager hands it over, and the user is forced to change it at first login.
 */
export interface TempCredentialResponse {
  user: UserSummary;
  temporaryPassword: string;
}

export const PASSWORD_MIN_LENGTH = 10;
