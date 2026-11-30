import type { AuthUser, Role, UserSummary } from '@pm-desk/types';
import { capabilitiesFor, isRole } from '@pm-desk/types';

/** The shape every user query in the app selects, so the mappers below always fit. */
export const userWithTeams = {
  include: {
    teamMembers: {
      include: { team: { select: { id: true, name: true } } },
      where: { team: { deletedAt: null } },
    },
  },
} as const;

type TeamMemberRow = {
  isLead: boolean;
  team: { id: string; name: string };
};

type UserRow = {
  id: string;
  email: string;
  name: string;
  role: string;
  designation: string | null;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: Date | null;
  failedLoginCount: number;
  lastLoginAt: Date | null;
  createdAt: Date;
  teamMembers: TeamMemberRow[];
};

/**
 * `role` is a plain string in SQLite, so anything unrecognised is treated as the
 * least privileged role rather than trusted.
 */
export function safeRole(value: string): Role {
  return isRole(value) ? value : 'MEMBER';
}

function mapTeams(rows: TeamMemberRow[]) {
  return rows.map((row) => ({
    id: row.team.id,
    name: row.team.name,
    isLead: row.isLead,
  }));
}

export function toAuthUser(user: UserRow): AuthUser {
  const role = safeRole(user.role);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role,
    designation: user.designation,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    capabilities: [...capabilitiesFor(role)],
    teams: mapTeams(user.teamMembers),
  };
}

export function toUserSummary(user: UserRow): UserSummary {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: safeRole(user.role),
    designation: user.designation,
    phone: user.phone,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    // Only reported while the lock is still in force; a past timestamp is
    // history, not a state the UI should act on.
    lockedUntil:
      user.lockedUntil && user.lockedUntil > new Date()
        ? user.lockedUntil.toISOString()
        : null,
    failedLoginCount: user.failedLoginCount,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    teams: mapTeams(user.teamMembers),
  };
}
