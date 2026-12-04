/**
 * Delivery vocabulary: clients, projects, milestones.
 *
 * As everywhere else here, these land in SQLite as plain strings. This file is
 * the only definition of the allowed values — the API validates against it and
 * the UI renders from it, so the two cannot drift.
 */

export const PROJECT_TYPES = ['NEW_BUILD', 'RETAINER', 'MAINTENANCE'] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  NEW_BUILD: 'New build',
  RETAINER: 'Retainer',
  MAINTENANCE: 'Maintenance',
};

export const PROJECT_STATUSES = [
  'PLANNING',
  'ACTIVE',
  'ON_HOLD',
  'COMPLETED',
  'CANCELLED',
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  PLANNING: 'Planning',
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/** A project nobody is working on any more. */
export const CLOSED_PROJECT_STATUSES: readonly ProjectStatus[] = ['COMPLETED', 'CANCELLED'];

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  P1: 'P1 · Critical',
  P2: 'P2 · High',
  P3: 'P3 · Normal',
  P4: 'P4 · Low',
};

export const BILLING_MODELS = ['FIXED', 'HOURLY', 'RETAINER'] as const;
export type BillingModel = (typeof BILLING_MODELS)[number];

export const BILLING_MODEL_LABELS: Record<BillingModel, string> = {
  FIXED: 'Fixed bid',
  HOURLY: 'Hourly',
  RETAINER: 'Retainer',
};

export const PROJECT_MEMBER_ROLES = ['LEAD', 'MEMBER', 'REVIEWER', 'QA'] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];

export const PROJECT_MEMBER_ROLE_LABELS: Record<ProjectMemberRole, string> = {
  LEAD: 'Lead',
  MEMBER: 'Member',
  REVIEWER: 'Reviewer',
  QA: 'QA',
};

export const MILESTONE_STATUSES = ['PENDING', 'IN_PROGRESS', 'DONE', 'BLOCKED'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  BLOCKED: 'Blocked',
};

/**
 * Tasks use the same four words as milestones, deliberately: one vocabulary
 * for the state of work, so a badge means the same thing wherever it appears.
 * They are listed separately rather than aliased because the two are free to
 * diverge later, and an alias would hide that decision.
 */
export const TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'DONE', 'BLOCKED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  BLOCKED: 'Blocked',
};

export const TAG_GROUPS = ['TECH', 'SERVICE', 'COMMERCIAL', 'FLAG', 'OTHER'] as const;
export type TagGroup = (typeof TAG_GROUPS)[number];

export const TAG_GROUP_LABELS: Record<TagGroup, string> = {
  TECH: 'Technology',
  SERVICE: 'Service',
  COMMERCIAL: 'Commercial',
  FLAG: 'Flag',
  OTHER: 'Other',
};

/**
 * Health is derived, never stored. One fewer field for someone to forget to
 * update, and it cannot disagree with the milestones it is drawn from.
 */
export const PROJECT_HEALTHS = ['ON_TRACK', 'AT_RISK', 'DELAYED', 'ON_HOLD', 'CLOSED'] as const;
export type ProjectHealth = (typeof PROJECT_HEALTHS)[number];

export const PROJECT_HEALTH_LABELS: Record<ProjectHealth, string> = {
  ON_TRACK: 'On track',
  AT_RISK: 'At risk',
  DELAYED: 'Delayed',
  ON_HOLD: 'On hold',
  CLOSED: 'Closed',
};

/** Inside this many days, an unfinished milestone counts as pressure. */
export const AT_RISK_WINDOW_DAYS = 5;

export interface MilestoneSummary {
  id: string;
  projectId: string;
  title: string;
  deliverable: string | null;
  dueDate: string;
  status: MilestoneStatus;
  owner: { id: string; name: string } | null;
  completedAt: string | null;
  sortOrder: number;
  /** Whole days past due; 0 when not overdue or already done. */
  daysOverdue: number;
  /**
   * The work inside this milestone. It is a checklist, not a measure: the
   * project percentage still counts milestones done, so finishing tasks moves
   * nothing on its own. A milestone is done when someone says it is.
   */
  tasks: TaskSummary[];
}

/**
 * A unit of work under a milestone.
 *
 * Deliberately thin. There is no estimate and nothing to log time against,
 * because this is a delivery tracker and not a timesheet — the moment a task
 * carries minutes, people are expected to fill them in.
 */
export interface TaskSummary {
  id: string;
  milestoneId: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  /** Optional: plenty of work is "before the milestone", with no date of its own. */
  dueDate: string | null;
  owner: { id: string; name: string } | null;
  completedAt: string | null;
  sortOrder: number;
  /** Whole days past due; 0 when not overdue, not dated, or already done. */
  daysOverdue: number;
}

export interface ProjectTagSummary {
  id: string;
  name: string;
  group: TagGroup;
  color: string | null;
}

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  /**
   * Archived projects can still be opened and read by anyone who could see
   * them before — the record is often the reason to go back — but nothing
   * on them changes. The UI uses this to drop every write control.
   */
  isArchived: boolean;
  description: string | null;
  client: { id: string; name: string };
  manager: { id: string; name: string };
  team: { id: string; name: string } | null;
  type: ProjectType;
  status: ProjectStatus;
  priority: Priority;
  health: ProjectHealth;
  startDate: string;
  plannedEndDate: string;
  revisedEndDate: string | null;
  actualEndDate: string | null;
  /** Days between the planned and revised end dates; 0 when it has not moved. */
  slipDays: number;
  /** 0–100. Derived from milestones unless `progressOverride` is set. */
  progress: number;
  progressOverride: number | null;
  milestoneCount: number;
  milestonesDone: number;
  /** Open tickets on this project — what archiving has to warn about. */
  openTicketCount: number;
  /**
   * Hours on the maintenance period covering today, for anyone who can see
   * the project. Deliberately no rates or money: the team needs to know when
   * they are working past the bundle, not what it is worth.
   */
  maintenance: {
    contractId: string;
    label: string;
    periodEnd: string;
    bundledMinutes: number;
    consumedMinutes: number;
    remainingMinutes: number;
    isOverBundle: boolean;
  } | null;
  /** Contracts still running, which archiving has to warn about too. */
  liveContractCount: number;
  /**
   * Raised and unpaid, in paise. Null for anyone without `budget.view` —
   * the figure is withheld rather than zeroed, so nobody reads a blank as
   * "nothing outstanding".
   */
  outstandingInvoiceMinor: number | null;
  /** The soonest unfinished milestone, which is what a manager scans for. */
  nextMilestone: { id: string; title: string; dueDate: string; daysOverdue: number } | null;
  budgetAllocatedMinor: number | null;
  currency: string;
  billingModel: BillingModel;
  tags: ProjectTagSummary[];
  memberCount: number;
  createdAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  members: {
    id: string;
    name: string;
    email: string;
    designation: string | null;
    role: ProjectMemberRole;
  }[];
  milestones: MilestoneSummary[];
}

export interface ClientContactSummary {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  designation: string | null;
  isPrimary: boolean;
}

export interface ClientSummary {
  id: string;
  name: string;
  industry: string | null;
  website: string | null;
  notes: string | null;
  isActive: boolean;
  projectCount: number;
  activeProjectCount: number;
  contacts: ClientContactSummary[];
  createdAt: string;
}

// --- derivations, shared so the API and the UI cannot disagree -------------

export function isMilestoneOpen(status: MilestoneStatus): boolean {
  return status !== 'DONE';
}

/**
 * Whole days `dueDate` is past `now`. Negative values (still in the future)
 * come back as 0, so callers can treat this as "how late is it".
 */
export function daysOverdue(dueDate: Date, now: Date = new Date()): number {
  const day = 24 * 60 * 60 * 1000;
  const due = Date.UTC(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - due) / day));
}

export function daysUntil(dueDate: Date, now: Date = new Date()): number {
  const day = 24 * 60 * 60 * 1000;
  const due = Date.UTC(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / day);
}

export interface HealthInput {
  status: ProjectStatus;
  plannedEndDate: Date;
  revisedEndDate: Date | null;
  milestones: { dueDate: Date; status: MilestoneStatus }[];
}

/**
 * The rules, in order:
 *   closed or cancelled        -> CLOSED
 *   paused                     -> ON_HOLD
 *   an open milestone past due -> DELAYED
 *   a milestone is blocked,
 *     the end date has moved,
 *     or something is due soon -> AT_RISK
 *   otherwise                  -> ON_TRACK
 */
export function deriveHealth(input: HealthInput, now: Date = new Date()): ProjectHealth {
  if (CLOSED_PROJECT_STATUSES.includes(input.status)) return 'CLOSED';
  if (input.status === 'ON_HOLD') return 'ON_HOLD';

  const open = input.milestones.filter((m) => isMilestoneOpen(m.status));
  if (open.some((m) => daysOverdue(m.dueDate, now) > 0)) return 'DELAYED';

  // Somebody has said in as many words that this cannot proceed. Even with the
  // date still ahead, that is not "on track".
  if (open.some((m) => m.status === 'BLOCKED')) return 'AT_RISK';

  const endMoved =
    input.revisedEndDate !== null &&
    input.revisedEndDate.getTime() > input.plannedEndDate.getTime();
  if (endMoved) return 'AT_RISK';

  const dueSoon = open.some((m) => {
    const until = daysUntil(m.dueDate, now);
    return until >= 0 && until <= AT_RISK_WINDOW_DAYS;
  });
  if (dueSoon) return 'AT_RISK';

  // A deadline already passed with nothing open left is just unfinished
  // paperwork, not a delay.
  if (open.length === 0 && daysOverdue(input.plannedEndDate, now) > 0) return 'AT_RISK';

  return 'ON_TRACK';
}

/** Milestone completion, unless a manager has overridden the number. */
export function deriveProgress(
  milestones: { status: MilestoneStatus }[],
  override: number | null,
): number {
  if (override !== null) return Math.min(100, Math.max(0, override));
  if (milestones.length === 0) return 0;

  const done = milestones.filter((m) => m.status === 'DONE').length;
  return Math.round((done / milestones.length) * 100);
}

/**
 * Paise to a readable amount.
 *
 * Paise are shown only when the amount has them. Rounding everything to
 * whole rupees made a spend of ₹56,000.50 and a remainder of ₹44,000 add
 * up to one rupee more than the ₹1,00,000 budget they came from.
 */
export function formatMinor(minor: number | null, currency = 'INR'): string {
  if (minor === null) return '—';
  const fraction = minor % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: fraction,
    maximumFractionDigits: fraction,
  }).format(minor / 100);
}

export function isProjectType(value: unknown): value is ProjectType {
  return typeof value === 'string' && (PROJECT_TYPES as readonly string[]).includes(value);
}
export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === 'string' && (PROJECT_STATUSES as readonly string[]).includes(value);
}
export function isPriority(value: unknown): value is Priority {
  return typeof value === 'string' && (PRIORITIES as readonly string[]).includes(value);
}
export function isMilestoneStatus(value: unknown): value is MilestoneStatus {
  return typeof value === 'string' && (MILESTONE_STATUSES as readonly string[]).includes(value);
}
export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}
export function isBillingModel(value: unknown): value is BillingModel {
  return typeof value === 'string' && (BILLING_MODELS as readonly string[]).includes(value);
}
export function isTagGroup(value: unknown): value is TagGroup {
  return typeof value === 'string' && (TAG_GROUPS as readonly string[]).includes(value);
}
export function isProjectMemberRole(value: unknown): value is ProjectMemberRole {
  return (
    typeof value === 'string' && (PROJECT_MEMBER_ROLES as readonly string[]).includes(value)
  );
}
