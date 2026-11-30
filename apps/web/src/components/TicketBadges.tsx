import type { AgeBucketKey, IntakeChannel, TicketSource, TicketStatus } from '@pm-desk/types';
import { INTAKE_CHANNEL_LABELS, TICKET_STATUS_LABELS } from '@pm-desk/types';

const STATUS_TONES: Record<TicketStatus, string> = {
  NEW: 'bg-accent-soft text-accent-strong',
  ASSIGNED: 'bg-hold-soft text-hold-ink',
  IN_PROGRESS: 'bg-warn-soft text-warn-ink',
  BLOCKED: 'bg-bad-soft text-bad-ink',
  RESOLVED: 'bg-ok-soft text-ok-ink',
  CLOSED: 'bg-hold-soft text-hold-ink',
};

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`chip ${STATUS_TONES[status]}`}>{TICKET_STATUS_LABELS[status]}</span>;
}

/** Age tones match the dashboard buckets: fresh, aging, then overdue-looking. */
const AGE_TONES: Record<AgeBucketKey, string> = {
  fresh: 'text-muted',
  aging: 'text-warn-ink font-semibold',
  stale: 'text-bad-ink font-bold',
};

export function TicketAge({ days, bucket }: { days: number; bucket: AgeBucketKey }) {
  return (
    <span className={`tnum text-[11px] ${AGE_TONES[bucket]}`}>
      {days === 0 ? 'today' : `${days}d old`}
    </span>
  );
}

const WhatsAppGlyph = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.7-5.2A8.5 8.5 0 1 1 21 11.5z" />
  </svg>
);

const AppGlyph = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <rect x="6" y="3" width="12" height="18" rx="2" />
    <path d="M11 18h2" />
  </svg>
);

/**
 * Where it came from. Worth showing on every row: a request pasted out of
 * WhatsApp carries different weight from one a developer filed themselves.
 */
export function ChannelChip({
  channel,
  source,
}: {
  channel: IntakeChannel;
  source: TicketSource;
}) {
  const tone =
    source === 'CLIENT' ? 'bg-hold-soft text-hold-ink' : 'bg-accent-soft text-accent-strong';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-chip px-2 py-1 text-[10px] font-semibold ${tone}`}
    >
      {channel === 'APP' ? <AppGlyph /> : <WhatsAppGlyph />}
      {INTAKE_CHANNEL_LABELS[channel]}
    </span>
  );
}
