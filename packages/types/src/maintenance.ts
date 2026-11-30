/**
 * Maintenance: annual contracts and the recurring checks that go with them.
 *
 * The numbers here are all derived rather than stored. Consumed hours come
 * from billable tickets, and renewal state from the period end — so neither
 * can sit stale while the thing it describes has moved on.
 */

export const CHECK_KINDS = ['SSL', 'DOMAIN', 'BACKUP', 'UPTIME', 'OTHER'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export const CHECK_KIND_LABELS: Record<CheckKind, string> = {
  SSL: 'SSL certificate',
  DOMAIN: 'Domain renewal',
  BACKUP: 'Backup verification',
  UPTIME: 'Uptime review',
  OTHER: 'Other',
};

export const CONTRACT_STATES = ['UPCOMING', 'ACTIVE', 'DUE_RENEWAL', 'EXPIRED'] as const;
export type ContractState = (typeof CONTRACT_STATES)[number];

export const CONTRACT_STATE_LABELS: Record<ContractState, string> = {
  UPCOMING: 'Not started',
  ACTIVE: 'Active',
  DUE_RENEWAL: 'Due renewal',
  EXPIRED: 'Expired',
};

/** How the bundle is going: fine, nearly gone, or over. */
export const BUNDLE_STATES = ['HEALTHY', 'TIGHT', 'EXHAUSTED'] as const;
export type BundleState = (typeof BUNDLE_STATES)[number];

/** Past this share of the bundle, it is worth a conversation about renewal. */
export const BUNDLE_TIGHT_AT = 0.8;

export interface MaintenanceCheckSummary {
  id: string;
  projectId: string;
  kind: CheckKind;
  label: string;
  notes: string | null;
  dueAt: string;
  intervalDays: number | null;
  lastCompletedAt: string | null;
  /** Negative when still ahead, 0 on the day, positive once overdue. */
  daysOverdue: number;
  daysUntilDue: number;
  isOverdue: boolean;
  /** Within a fortnight, which is when a certificate starts to matter. */
  isDueSoon: boolean;
  /** Has an interval, so completing it schedules the next one. */
  isRecurring: boolean;
  /**
   * Its project has been archived. Still listed, because the history is
   * worth keeping, but it is nobody's job any more — so it does not count
   * as overdue and will not be chased by the nightly sweep.
   */
  isPaused: boolean;
  /**
   * A one-off that has been done. It is finished, not due again — parking it
   * a year out would bring back something nobody has to do twice.
   */
  isDone: boolean;
}

export interface MaintenanceContractSummary {
  id: string;
  project: { id: string; code: string; name: string };
  client: { id: string; name: string };
  label: string;
  periodStart: string;
  periodEnd: string;

  bundledMinutes: number;
  /** Billable ticket time reported inside this period. */
  consumedMinutes: number;
  remainingMinutes: number;
  /** Not capped: 117% is the honest answer when the bundle is overrun. */
  percentUsed: number;
  isOverBundle: boolean;
  bundleState: BundleState;

  overageMinutes: number;
  overageRateMinor: number | null;
  /** What the overage is worth, when a rate is set. */
  overageValueMinor: number | null;
  currency: string;

  renewalNoticeDays: number;
  autoRenew: boolean;
  daysToRenewal: number;
  state: ContractState;

  notes: string | null;
  /**
   * Overdue checks on the same project. Reported only against the period
   * covering today — a contract that has not started has nobody minding it,
   * and showing it the same warning twice over just doubles the noise.
   */
  checksOverdue: number;
  /** A later period already exists, so this one has been renewed. */
  hasSuccessor: boolean;
  createdAt: string;
}

const DAY = 24 * 60 * 60 * 1000;

/** Whole days between two dates, ignoring the time of day. */
export function wholeDaysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / DAY);
}

export function deriveContractState(
  periodStart: Date,
  periodEnd: Date,
  renewalNoticeDays: number,
  now: Date = new Date(),
): ContractState {
  if (now < periodStart) return 'UPCOMING';
  if (now > periodEnd) return 'EXPIRED';

  const daysLeft = wholeDaysBetween(now, periodEnd);
  return daysLeft <= renewalNoticeDays ? 'DUE_RENEWAL' : 'ACTIVE';
}

export function deriveBundleState(
  bundledMinutes: number,
  consumedMinutes: number,
): BundleState {
  // A contract with no bundle is time-and-materials: nothing to exhaust.
  if (bundledMinutes <= 0) return 'HEALTHY';
  if (consumedMinutes >= bundledMinutes) return 'EXHAUSTED';
  return consumedMinutes / bundledMinutes >= BUNDLE_TIGHT_AT ? 'TIGHT' : 'HEALTHY';
}

/**
 * What the time beyond the bundle is worth. The rate is per hour but minutes
 * are the unit everywhere else, so this converts once, here, rather than in
 * every caller.
 */
export function overageValue(
  overageMinutes: number,
  overageRateMinor: number | null,
): number | null {
  if (overageRateMinor === null || overageMinutes <= 0) return null;
  return Math.round((overageMinutes / 60) * overageRateMinor);
}

export function isCheckKind(value: unknown): value is CheckKind {
  return typeof value === 'string' && (CHECK_KINDS as readonly string[]).includes(value);
}
