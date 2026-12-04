/**
 * In-app notifications and the dashboard rollup.
 *
 * Notifications are in-app only: a bell with an unread count and a list.
 * Nothing is emailed. Everyone here signs in daily, and an SMTP account
 * would mean credentials to hold and deliverability to watch for a message
 * the person will see anyway next time they open the app.
 *
 * They are raised by a nightly sweep rather than at the moment something
 * changes, because every one of them is about time passing — a date reached,
 * a ticket sitting too long — not about somebody pressing a button.
 */

import type { AgeBucketKey } from './tickets';
import type { ProjectHealth } from './delivery';

export const NOTIFICATION_KINDS = [
  'MILESTONE_OVERDUE',
  'TICKET_AGING',
  'CHECK_DUE',
  'CHECK_OVERDUE',
  'INVOICE_OVERDUE',
  'CONTRACT_EXPIRING',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  MILESTONE_OVERDUE: 'Milestone overdue',
  TICKET_AGING: 'Ticket sitting too long',
  CHECK_DUE: 'Maintenance check due',
  CHECK_OVERDUE: 'Maintenance check overdue',
  INVOICE_OVERDUE: 'Invoice overdue',
  CONTRACT_EXPIRING: 'Contract ending soon',
};

/**
 * Only the money ones are restricted. A member needs to know their own
 * milestone has slipped; what the client owes is not their business.
 */
export const MONEY_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'INVOICE_OVERDUE',
  'CONTRACT_EXPIRING',
];

export function isNotificationKind(value: unknown): value is NotificationKind {
  return (
    typeof value === 'string' && (NOTIFICATION_KINDS as readonly string[]).includes(value)
  );
}

export interface NotificationSummary {
  id: string;
  kind: NotificationKind;
  /** One line, already written out — the client does no sentence building. */
  title: string;
  /** The detail under it: which project, how late, who owns it. */
  body: string;
  /** Where to go when it is tapped, as an app path. */
  href: string;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationFeed {
  items: NotificationSummary[];
  unread: number;
}

/** How many a bell shows before it gives up counting. */
export const UNREAD_CAP = 99;

export function unreadLabel(count: number): string {
  return count > UNREAD_CAP ? `${UNREAD_CAP}+` : String(count);
}

// --- the dashboard --------------------------------------------------------

export interface DashboardProjectRow {
  id: string;
  code: string;
  name: string;
  health: ProjectHealth;
  progress: number;
  /** Days the end date has moved by; 0 when it has not. */
  slipDays: number;
  plannedEndDate: string;
  openTicketCount: number;
}

export interface DashboardMilestoneRow {
  id: string;
  title: string;
  project: { id: string; code: string };
  dueDate: string;
  /** Positive once past due; negative while still ahead. */
  daysOverdue: number;
  owner: { id: string; name: string } | null;
}

/**
 * A task assigned to the person asking, for the "Yours to do" panel.
 *
 * Carries the milestone and project it sits under, because a task title on
 * its own ("Fix the validation") says nothing about which piece of work it
 * belongs to.
 */
export interface DashboardTaskRow {
  id: string;
  title: string;
  project: { id: string; code: string; name: string };
  milestone: { id: string; title: string };
  /** Null where the task has no date of its own. */
  dueDate: string | null;
  /** Positive once past due; 0 when undated or not yet due. */
  daysOverdue: number;
}

export interface DashboardTicketRow {
  id: string;
  number: string;
  title: string;
  project: { id: string; code: string };
  ageDays: number;
  ageBucket: AgeBucketKey;
  assignee: { id: string; name: string } | null;
}

export interface DashboardCheckRow {
  id: string;
  label: string;
  project: { id: string; code: string };
  dueAt: string;
  daysOverdue: number;
  isOverdue: boolean;
}

export interface DashboardInvoiceRow {
  id: string;
  number: string;
  client: string;
  project: { id: string; code: string };
  totalMinor: number;
  currency: string;
  dueOn: string | null;
  daysOverdue: number;
}

export interface DashboardContractRow {
  id: string;
  label: string;
  project: { id: string; code: string };
  periodEnd: string;
  daysLeft: number;
  hasSuccessor: boolean;
}

/**
 * Shaped by what the person may see rather than by their role name: each
 * section is `null` when the capability for it is missing, so the client
 * renders what it is given and never has to decide what to hide.
 */
export interface DashboardSummary {
  /** `portfolio` for everything they can see, `own` for their own work. */
  scope: 'portfolio' | 'own';
  generatedAt: string;

  delivery: {
    activeProjects: number;
    byHealth: Record<ProjectHealth, number>;
    /** Worst first: delayed and at-risk before anything on track. */
    attention: DashboardProjectRow[];
    milestonesOverdue: DashboardMilestoneRow[];
    milestonesDueSoon: DashboardMilestoneRow[];
  };

  /**
   * Open tasks assigned to the person asking, soonest first. Always present,
   * for everyone: a task is their own work, not someone else's figures.
   */
  tasks: {
    open: number;
    mine: DashboardTaskRow[];
  };

  tickets: {
    open: number;
    byBucket: Record<AgeBucketKey, number>;
    /** Open tickets assigned to the person asking. */
    mine: number;
    oldest: DashboardTicketRow[];
  };

  /** Null without `amc.read`. */
  maintenance: {
    checksOverdue: DashboardCheckRow[];
    checksDueSoon: DashboardCheckRow[];
    contractsExpiring: DashboardContractRow[];
  } | null;

  /** Null without `budget.view`. */
  money: {
    outstandingMinor: number;
    overdueMinor: number;
    draftedMinor: number;
    receivedThisMonthMinor: number;
    /**
     * Maintenance worked past the bundle that nothing has been billed for.
     * The same figure the budget page shows, summed across what the caller
     * can see — taken from the budget rollup rather than worked out again,
     * so the two can never disagree.
     */
    unbilledOverageMinor: number;
    currency: string;
    overdueInvoices: DashboardInvoiceRow[];
  } | null;
}

/** A contract within this many days of its end is worth flagging. */
export const CONTRACT_EXPIRY_WINDOW_DAYS = 30;

/** A milestone this close to its due date shows under "due soon". */
export const MILESTONE_SOON_DAYS = 7;

/** How many rows each dashboard list shows before "see all". */
export const DASHBOARD_LIST_LIMIT = 5;
