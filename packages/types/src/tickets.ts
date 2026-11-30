/**
 * Tickets: internal issues and client requests in one place.
 *
 * Clients have no login here, so a client request reaches us on WhatsApp or a
 * phone call and a manager types it in. That shapes most of what follows:
 * `intakeChannel`, `reportedAt` separate from when it was logged, and the
 * client's own words kept verbatim.
 */

export const TICKET_SOURCES = ['TEAM', 'CLIENT'] as const;
export type TicketSource = (typeof TICKET_SOURCES)[number];

export const TICKET_SOURCE_LABELS: Record<TicketSource, string> = {
  TEAM: 'Team',
  CLIENT: 'Client',
};

export const TICKET_CATEGORIES = [
  'BUG',
  'CHANGE_REQUEST',
  'SUPPORT',
  'ENHANCEMENT',
  'MAINTENANCE',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  BUG: 'Bug',
  CHANGE_REQUEST: 'Change request',
  SUPPORT: 'Support',
  ENHANCEMENT: 'Enhancement',
  MAINTENANCE: 'Maintenance',
};

export const TICKET_STATUSES = [
  'NEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'BLOCKED',
  'RESOLVED',
  'CLOSED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  NEW: 'New',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  BLOCKED: 'Blocked',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

/** Off the board: no longer counted as open work. */
export const CLOSED_TICKET_STATUSES: readonly TicketStatus[] = ['RESOLVED', 'CLOSED'];

export function isTicketOpen(status: TicketStatus): boolean {
  return !CLOSED_TICKET_STATUSES.includes(status);
}

export const INTAKE_CHANNELS = ['APP', 'WHATSAPP', 'CALL', 'EMAIL', 'MEETING'] as const;
export type IntakeChannel = (typeof INTAKE_CHANNELS)[number];

export const INTAKE_CHANNEL_LABELS: Record<IntakeChannel, string> = {
  APP: 'In app',
  WHATSAPP: 'WhatsApp',
  CALL: 'Phone call',
  EMAIL: 'Email',
  MEETING: 'Meeting',
};

/**
 * Age buckets, in days. There is no SLA engine on purpose: client tickets are
 * typed in after the fact, so a response clock would measure how quickly a
 * manager got round to logging it, not how quickly anyone replied.
 */
export const AGE_BUCKETS = [
  { key: 'fresh', label: '0–2 days', max: 2 },
  { key: 'aging', label: '3–7 days', max: 7 },
  // Day 7 belongs to the bucket above, so this starts at 8. The old label
  // said "7 days +", which claimed day 7 twice.
  { key: 'stale', label: '8 days +', max: Infinity },
] as const;
export type AgeBucketKey = (typeof AGE_BUCKETS)[number]['key'];

export function ageBucketFor(ageDays: number): AgeBucketKey {
  if (ageDays <= 2) return 'fresh';
  if (ageDays <= 7) return 'aging';
  return 'stale';
}

export interface TicketSummary {
  id: string;
  /** Built from the project's current code, e.g. AZK-0001-T007. */
  number: string;
  sequence: number;
  project: { id: string; code: string; name: string };
  client: { id: string; name: string };

  title: string;
  description: string | null;
  originalMessage: string | null;

  source: TicketSource;
  category: TicketCategory;
  priority: 'P1' | 'P2' | 'P3' | 'P4';
  status: TicketStatus;
  intakeChannel: IntakeChannel;

  raisedBy: { id: string; name: string };
  reportedByContact: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  milestone: { id: string; title: string } | null;

  reportedAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  resolutionNotes: string | null;
  reopenCount: number;

  billable: boolean;
  minutesSpent: number;

  /** Whole days since it was reported; frozen once resolved. */
  ageDays: number;
  ageBucket: AgeBucketKey;
  isOpen: boolean;
  createdAt: string;
}

export interface TicketCounts {
  open: number;
  fresh: number;
  aging: number;
  stale: number;
  fromClient: number;
  unassigned: number;
}

export function isTicketSource(value: unknown): value is TicketSource {
  return typeof value === 'string' && (TICKET_SOURCES as readonly string[]).includes(value);
}
export function isTicketCategory(value: unknown): value is TicketCategory {
  return typeof value === 'string' && (TICKET_CATEGORIES as readonly string[]).includes(value);
}
export function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === 'string' && (TICKET_STATUSES as readonly string[]).includes(value);
}
export function isIntakeChannel(value: unknown): value is IntakeChannel {
  return typeof value === 'string' && (INTAKE_CHANNELS as readonly string[]).includes(value);
}

/** Minutes to `2h 30m`, because hours as a decimal reads badly on a card. */
export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return '—';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}
