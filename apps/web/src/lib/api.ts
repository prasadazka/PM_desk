import type { ApiErrorBody, LoginResponse } from '@pm-desk/types';

const BASE = '/api/v1';

/**
 * The access token is held in memory only — never localStorage, so an XSS bug
 * cannot walk off with a long-lived credential. Reloading the page recovers the
 * session from the httpOnly refresh cookie instead.
 */
let accessToken: string | null = null;

/**
 * Set while a refresh is in flight, so every caller waits on one request.
 *
 * This matters more than it looks: refresh tokens rotate, so two refreshes
 * racing on the same cookie means the second presents an already-rotated
 * token. The server tolerates that briefly, but firing one request instead of
 * two is the real fix — React StrictMode mounts effects twice in development,
 * which made every page load do exactly this.
 */
let refreshInFlight: Promise<LoginResponse | null> | null = null;

type Listener = () => void;
const sessionLostListeners = new Set<Listener>();

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

/** Fires when the refresh cookie is gone or rejected — the app drops to login. */
export function onSessionLost(listener: Listener): () => void {
  sessionLostListeners.add(listener);
  return () => sessionLostListeners.delete(listener);
}

export class ApiError extends Error {
  readonly status: number;
  readonly messages: string[];

  constructor(status: number, body: ApiErrorBody | null) {
    const raw = body?.message;
    const messages = Array.isArray(raw) ? raw : [raw ?? 'Something went wrong.'];
    super(messages[0] ?? 'Something went wrong.');
    this.name = 'ApiError';
    this.status = status;
    this.messages = messages;
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Internal: stops a retried request from looping on another 401. */
  skipRefresh?: boolean;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, skipRefresh, headers, ...rest } = options;

  const response = await fetch(`${BASE}${path}`, {
    ...rest,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401 && !skipRefresh) {
    const renewed = await refreshAccessToken();
    if (renewed) {
      return api<T>(path, { ...options, skipRefresh: true });
    }
    notifySessionLost();
    throw new ApiError(401, await safeBody(response));
  }

  if (!response.ok) {
    throw new ApiError(response.status, await safeBody(response));
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * Exchanges the refresh cookie for a new session. Every entry point goes
 * through here, so concurrent callers share one request rather than racing
 * each other's token rotation.
 */
export async function restoreSession(): Promise<LoginResponse | null> {
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) return null;

      const session = (await response.json()) as LoginResponse;
      accessToken = session.accessToken;
      return session;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/** The same call, for places that only need the token back. */
export async function refreshAccessToken(): Promise<string | null> {
  const session = await restoreSession();
  return session?.accessToken ?? null;
}

function notifySessionLost(): void {
  accessToken = null;
  for (const listener of sessionLostListeners) listener();
}

async function safeBody(response: Response): Promise<ApiErrorBody | null> {
  try {
    return (await response.json()) as ApiErrorBody;
  } catch {
    return null;
  }
}
