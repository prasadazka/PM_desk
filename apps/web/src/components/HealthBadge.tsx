import type { MilestoneStatus, Priority, ProjectHealth, ProjectStatus } from '@pm-desk/types';
import {
  MILESTONE_STATUS_LABELS,
  PROJECT_HEALTH_LABELS,
  PROJECT_STATUS_LABELS,
} from '@pm-desk/types';

/**
 * The status palette from the approved style tile. Each tone differs in
 * lightness as well as hue, so it survives greyscale and reads for
 * colour-blind users.
 */
const HEALTH_TONES: Record<ProjectHealth, string> = {
  ON_TRACK: 'bg-ok-soft text-ok-ink',
  AT_RISK: 'bg-warn-soft text-warn-ink',
  DELAYED: 'bg-bad-soft text-bad-ink',
  ON_HOLD: 'bg-hold-soft text-hold-ink',
  CLOSED: 'bg-hold-soft text-hold-ink',
};

/** The bar fill matching each health, used for progress. */
export const HEALTH_FILL: Record<ProjectHealth, string> = {
  ON_TRACK: 'bg-ok',
  AT_RISK: 'bg-warn',
  DELAYED: 'bg-bad',
  ON_HOLD: 'bg-hold',
  CLOSED: 'bg-hold',
};

export function HealthBadge({ health }: { health: ProjectHealth }) {
  return <span className={`chip ${HEALTH_TONES[health]}`}>{PROJECT_HEALTH_LABELS[health]}</span>;
}

const STATUS_TONES: Record<ProjectStatus, string> = {
  PLANNING: 'bg-accent-soft text-accent-strong',
  ACTIVE: 'bg-ok-soft text-ok-ink',
  ON_HOLD: 'bg-hold-soft text-hold-ink',
  COMPLETED: 'bg-hold-soft text-hold-ink',
  CANCELLED: 'bg-bad-soft text-bad-ink',
};

export function StatusBadge({ status }: { status: ProjectStatus }) {
  return <span className={`chip ${STATUS_TONES[status]}`}>{PROJECT_STATUS_LABELS[status]}</span>;
}

const PRIORITY_TONES: Record<Priority, string> = {
  P1: 'bg-bad-soft text-bad-ink',
  P2: 'bg-warn-soft text-warn-ink',
  P3: 'bg-hold-soft text-hold-ink',
  P4: 'bg-hold-soft text-hold-ink',
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`chip ${PRIORITY_TONES[priority]}`}>{priority}</span>;
}

const MILESTONE_TONES: Record<MilestoneStatus, string> = {
  PENDING: 'bg-hold-soft text-hold-ink',
  IN_PROGRESS: 'bg-accent-soft text-accent-strong',
  DONE: 'bg-ok-soft text-ok-ink',
  BLOCKED: 'bg-bad-soft text-bad-ink',
};

export function MilestoneBadge({ status }: { status: MilestoneStatus }) {
  return (
    <span className={`chip ${MILESTONE_TONES[status]}`}>{MILESTONE_STATUS_LABELS[status]}</span>
  );
}

export function ProgressBar({
  value,
  health,
  className = '',
}: {
  value: number;
  health: ProjectHealth;
  className?: string;
}) {
  return (
    <div
      className={`h-2 overflow-hidden rounded-full bg-track ${className}`}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${value}% complete`}
    >
      <div
        className={`h-full rounded-full ${HEALTH_FILL[health]}`}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function TagChip({ name, group }: { name: string; group: string }) {
  const tone =
    group === 'FLAG'
      ? 'bg-bad-soft text-bad-ink'
      : group === 'COMMERCIAL'
        ? 'bg-hold-soft text-hold-ink'
        : 'bg-accent-soft text-accent-strong';
  return (
    <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold lowercase ${tone}`}>
      {name}
    </span>
  );
}

// Re-exported so the pages that already import dates from here keep working;
// the implementation lives in lib/format.ts, which every surface shares.
export { formatDay, formatDateTime, formatShortDay } from '../lib/format';
