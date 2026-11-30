/**
 * Date formatting for the whole app.
 *
 * Written out by hand rather than left to `toLocaleDateString`, which follows
 * the viewer's browser locale: the same screen read "03 Dec 2026" on one
 * machine and "Dec 03, 2026" on another. For an Indian team, day-first is the
 * expected order, and a shared tool should not change shape per laptop.
 */
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** `03 Dec 2026` */
export function formatDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';

  return `${pad(date.getDate())} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** `03 Dec` — for places where the year is obvious from context. */
export function formatShortDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';

  return `${pad(date.getDate())} ${MONTHS[date.getMonth()]}`;
}

/** `03 Dec 2026, 15:04` — 24-hour, so there is no am/pm ambiguity. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';

  return `${formatDay(iso)}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
