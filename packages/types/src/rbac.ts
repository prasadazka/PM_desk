/**
 * Roles and capabilities.
 *
 * SQLite has no native enums, so every one of these lands in the database as a
 * plain string. These constants are the only definition of the allowed values:
 * the API validates against them on the way in, and the UI reads the same list.
 */

export const ROLES = ['ADMIN', 'MANAGER', 'MEMBER', 'FINANCE'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  MEMBER: 'Team member',
  FINANCE: 'Finance',
};

/**
 * Capabilities are the real permission unit. Guards check these, never the role,
 * so a role can be re-pointed without touching controllers.
 */
export const CAPABILITIES = [
  // people
  'user.read',
  'user.create',
  'user.update',
  'user.deactivate',
  'user.reset_password',
  'team.read',
  'team.manage',

  // clients
  'client.read',
  'client.manage',

  // projects — `project.read.all` sees the whole portfolio, `project.read.own`
  // only projects the user manages or is a member of. The service layer scopes
  // the query; the UI never does the filtering.
  'project.read.all',
  'project.read.own',
  'project.create',
  'project.update',
  'project.archive',
  // Admin only, by omission from every role list below: archiving is how a
  // project leaves the running list, and undoing it should not be routine.
  'project.restore',
  'milestone.manage',
  // Tasks sit under a milestone and are managed by whoever is doing the work,
  // which is the same rule milestones follow.
  'task.manage',
  'progress.update',

  // money
  'budget.view',
  'budget.manage',
  'invoice.manage',

  // tickets
  'ticket.read',
  'ticket.create',
  'ticket.log_for_client',
  'ticket.update',
  'ticket.close',

  // project content
  'note.read',
  'note.create',
  'link.read',
  'link.manage',
  'credential.view',
  'file.upload',

  // maintenance
  'amc.read',
  'amc.manage',

  // oversight
  'report.view',
  'audit.view',
  'settings.manage',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const MEMBER_CAPS: Capability[] = [
  'project.read.own',
  'progress.update',
  'milestone.manage',
  'task.manage',
  'ticket.read',
  'ticket.create',
  'ticket.update',
  'note.read',
  'note.create',
  'link.read',
  // Adding a repository or staging URL is ordinary delivery work. The
  // service still refuses to let anyone without `credential.view` create,
  // edit or remove a restricted link.
  'link.manage',
  'file.upload',
  'team.read',
  'user.read',
];

const MANAGER_CAPS: Capability[] = [
  ...MEMBER_CAPS,
  'user.create',
  'user.update',
  'user.reset_password',
  'team.manage',
  'client.read',
  'client.manage',
  'project.read.all',
  'project.create',
  'project.update',
  'project.archive',
  'budget.view',
  'ticket.log_for_client',
  'ticket.close',
  // `link.manage` already comes through MEMBER_CAPS; what a manager adds is
  // being allowed to see and restrict the sensitive ones.
  'credential.view',
  'amc.read',
  'amc.manage',
  'report.view',
];

const FINANCE_CAPS: Capability[] = [
  'user.read',
  'team.read',
  'client.read',
  'project.read.all',
  'budget.view',
  'budget.manage',
  'invoice.manage',
  'amc.read',
  'report.view',
  'note.read',
];

export const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  ADMIN: CAPABILITIES,
  MANAGER: MANAGER_CAPS,
  FINANCE: FINANCE_CAPS,
  MEMBER: MEMBER_CAPS,
};

export function capabilitiesFor(role: Role): readonly Capability[] {
  return ROLE_CAPABILITIES[role] ?? [];
}

export function roleHas(role: Role, capability: Capability): boolean {
  return capabilitiesFor(role).includes(capability);
}

/**
 * Which roles each role is allowed to hand out. This is deliberately narrower
 * than `user.create`: a manager can create team members, but only an admin can
 * mint another admin, manager or finance login. Enforced server-side in
 * UsersService — the capability alone is not enough.
 */
export const ASSIGNABLE_ROLES: Record<Role, readonly Role[]> = {
  ADMIN: ROLES,
  MANAGER: ['MEMBER'],
  FINANCE: [],
  MEMBER: [],
};

export function canAssignRole(actor: Role, target: Role): boolean {
  return ASSIGNABLE_ROLES[actor].includes(target);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
