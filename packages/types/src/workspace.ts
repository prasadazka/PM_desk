/**
 * Notes, links and files: the things hung off a project that are not work
 * items. Everything here is internal — clients have no login, so there is no
 * internal/visible distinction to get wrong.
 */

export const LINK_KINDS = [
  'REPO',
  'STAGING',
  'LIVE',
  'DESIGN',
  'DRIVE',
  'HOSTING',
  'CREDENTIALS',
  'OTHER',
] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const LINK_KIND_LABELS: Record<LinkKind, string> = {
  REPO: 'Repository',
  STAGING: 'Staging',
  LIVE: 'Live site',
  DESIGN: 'Designs',
  DRIVE: 'Drive folder',
  HOSTING: 'Hosting panel',
  CREDENTIALS: 'Credentials',
  OTHER: 'Other',
};

/**
 * Kinds that point at somewhere credentials live, and so default to being
 * withheld. The flag is still per link — a hosting panel without a password
 * attached is just a URL.
 */
export const SENSITIVE_BY_DEFAULT: readonly LinkKind[] = ['CREDENTIALS', 'HOSTING'];

export interface ProjectLinkSummary {
  id: string;
  projectId: string;
  kind: LinkKind;
  label: string;
  /**
   * Null when the link is marked sensitive and the caller lacks
   * `credential.view`. The link is still listed: knowing a vault exists is
   * harmless, knowing where it is is not.
   */
  url: string | null;
  notes: string | null;
  isSensitive: boolean;
  /** True when the address was withheld, so the UI can say why. */
  isWithheld: boolean;
  createdAt: string;
}

export interface AttachmentSummary {
  id: string;
  projectId: string;
  ticketId: string | null;
  milestoneId: string | null;
  noteId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: { id: string; name: string } | null;
  createdAt: string;
}

export interface ProjectNoteSummary {
  id: string;
  projectId: string;
  body: string;
  author: { id: string; name: string } | null;
  pinned: boolean;
  parentId: string | null;
  editedAt: string | null;
  createdAt: string;
  attachments: AttachmentSummary[];
  /** Replies, oldest first. Only ever one level deep. */
  replies: ProjectNoteSummary[];
}

/** 10 MB. Big enough for a screenshot or a signed PDF, small enough to serve. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Types that run if something later serves them carelessly, or that browsers
 * have historically been talked into executing. Refused on the way in rather
 * than relied on being served safely.
 */
export const BLOCKED_UPLOAD_EXTENSIONS: readonly string[] = [
  '.exe', '.dll', '.bat', '.cmd', '.com', '.scr', '.msi', '.ps1', '.vbs',
  '.js', '.mjs', '.jar', '.sh', '.app', '.deb', '.rpm', '.html', '.htm', '.svg',
];

export function isBlockedUpload(filename: string): boolean {
  const lower = filename.toLowerCase();
  return BLOCKED_UPLOAD_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/** `2.4 MB`, for a file list. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isLinkKind(value: unknown): value is LinkKind {
  return typeof value === 'string' && (LINK_KINDS as readonly string[]).includes(value);
}

/**
 * Accepts what people actually paste. A bare hostname gets https:// put in
 * front; anything that is not http or https is refused, so a link cannot
 * carry a `javascript:` payload to whoever clicks it.
 */
export function normaliseUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}
