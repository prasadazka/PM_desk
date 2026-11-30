import type { Capability, Role } from './rbac';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  designation: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  capabilities: Capability[];
  teams: { id: string; name: string; isLead: boolean }[];
}

export interface LoginResponse {
  accessToken: string;
  /** Seconds until `accessToken` expires. The refresh token is an httpOnly cookie. */
  expiresIn: number;
  user: AuthUser;
}

export interface RefreshResponse {
  accessToken: string;
  expiresIn: number;
}

/** Shape of the JWT access-token payload. */
export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: Role;
  /** Bumped when a user is deactivated or has their password reset, to kill live tokens. */
  tv: number;
}

export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  error?: string;
}
