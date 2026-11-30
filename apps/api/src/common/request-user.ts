import type { Capability, Role } from '@pm-desk/types';

/** What the JWT strategy hangs off `request.user` after a token validates. */
export interface RequestUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  capabilities: Capability[];
  mustChangePassword: boolean;
}
