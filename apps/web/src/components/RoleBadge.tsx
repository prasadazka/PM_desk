import type { Role } from '@pm-desk/types';
import { ROLE_LABELS } from '@pm-desk/types';

/**
 * Roles differ in lightness as well as hue, matching the status palette, so the
 * badges stay distinguishable in greyscale.
 */
const TONES: Record<Role, string> = {
  ADMIN: 'bg-accent-soft text-accent-strong',
  MANAGER: 'bg-ok-soft text-ok-ink',
  FINANCE: 'bg-warn-soft text-warn-ink',
  MEMBER: 'bg-hold-soft text-hold-ink',
};

export function RoleBadge({ role }: { role: Role }) {
  return <span className={`chip ${TONES[role]}`}>{ROLE_LABELS[role]}</span>;
}
