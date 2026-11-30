/**
 * Budget: costs out, invoices in.
 *
 * Every amount is an integer in the minor unit (paise). Rupees only exist in
 * the form fields and in what gets rendered — never in storage, never on the
 * wire, and never in a calculation.
 */

export const COST_CATEGORIES = [
  'MANPOWER',
  'SUBSCRIPTION',
  'VENDOR',
  'HOSTING',
  'TRAVEL',
  'OTHER',
] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];

export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  MANPOWER: 'Manpower',
  SUBSCRIPTION: 'Subscription',
  VENDOR: 'Vendor',
  HOSTING: 'Hosting',
  TRAVEL: 'Travel',
  OTHER: 'Other',
};

export const INVOICE_STATUSES = ['DRAFT', 'RAISED', 'PAID', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: 'Draft',
  RAISED: 'Raised',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
};

/** Past this share of the budget, it is worth saying something. */
export const BURN_WARNING_AT = 0.8;

export const BUDGET_STATES = ['HEALTHY', 'TIGHT', 'OVERSPENT', 'UNBUDGETED'] as const;
export type BudgetState = (typeof BUDGET_STATES)[number];

export interface CostEntrySummary {
  id: string;
  projectId: string;
  category: CostCategory;
  description: string;
  vendor: string | null;
  amountMinor: number;
  currency: string;
  incurredOn: string;
  recordedBy: { id: string; name: string } | null;
  createdAt: string;
}

export interface InvoiceSummary {
  id: string;
  number: string;
  project: { id: string; code: string; name: string };
  client: { id: string; name: string };
  title: string;

  amountMinor: number;
  taxMinor: number;
  /** Net plus tax, computed rather than stored so the two cannot disagree. */
  totalMinor: number;
  currency: string;

  status: InvoiceStatus;
  /** Raised, past its due date and unpaid. Derived, never stored. */
  isOverdue: boolean;
  daysOverdue: number;

  issuedOn: string | null;
  dueOn: string | null;
  paidOn: string | null;
  milestone: { id: string; title: string } | null;
  /** Set when this invoice bills maintenance overage. */
  contractId: string | null;
  notes: string | null;
  createdAt: string;
}

/** What a project's money looks like, for the card and the project page. */
export interface ProjectBudgetSummary {
  projectId: string;
  code: string;
  name: string;
  client: { id: string; name: string };
  currency: string;

  allocatedMinor: number | null;
  spentMinor: number;
  /**
   * Raised and paid only. A draft has not gone to the client, so counting
   * it as invoiced overstates what has actually been billed.
   */
  invoicedMinor: number;
  /** Sitting in draft, not yet sent. */
  draftedMinor: number;
  receivedMinor: number;
  /** Raised, unpaid, past due. */
  overdueMinor: number;

  /** Allocated minus spent. Negative once it is overspent. */
  varianceMinor: number | null;
  /** 0–100+, uncapped: 117% is the honest answer. Null with no budget. */
  burnPercent: number | null;
  state: BudgetState;

  /**
   * Maintenance overage on the period covering today that has not been
   * invoiced yet — the one number that connects the two modules.
   */
  unbilledOverageMinor: number;
  /**
   * The contract that overage belongs to, so an invoice raised for it can be
   * tagged and counted against that contract rather than against every
   * invoice on the project.
   */
  contractIdForOverage: string | null;

  costCount: number;
  invoiceCount: number;
}

export function deriveBudgetState(
  allocatedMinor: number | null,
  spentMinor: number,
): BudgetState {
  if (allocatedMinor === null || allocatedMinor <= 0) return 'UNBUDGETED';
  if (spentMinor > allocatedMinor) return 'OVERSPENT';
  return spentMinor / allocatedMinor >= BURN_WARNING_AT ? 'TIGHT' : 'HEALTHY';
}

export function isCostCategory(value: unknown): value is CostCategory {
  return typeof value === 'string' && (COST_CATEGORIES as readonly string[]).includes(value);
}

export function isInvoiceStatus(value: unknown): value is InvoiceStatus {
  return typeof value === 'string' && (INVOICE_STATUSES as readonly string[]).includes(value);
}

/**
 * Rupees typed into a form to paise for storage.
 *
 * Rounded, because `12.345 * 100` is 1234.4999999999998 in binary floating
 * point and a stored fraction of a paisa would be a rounding bug waiting to
 * surface in a total.
 */
export function rupeesToMinor(rupees: string | number): number {
  const value = typeof rupees === 'string' ? Number(rupees) : rupees;
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

/** Paise back to a rupee figure for a form field. */
export function minorToRupees(minor: number | null): string {
  if (minor === null) return '';
  return String(minor / 100);
}

/**
 * True when the amount has paise. Used to decide whether to show them:
 * rounding ₹56,000.50 to ₹56,001 made a spend and a remainder add up to
 * one rupee more than the budget.
 */
export function hasPaise(minor: number): boolean {
  return minor % 100 !== 0;
}
