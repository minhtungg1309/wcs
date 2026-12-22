import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  code: string;
  username: string;
  name: string;
  email: string;
  /** Stable role codes. Display names never grant authority. */
  roles: string[];
  /** Permission codes read from the database for this request. */
  permissions?: string[];
  mustChangePassword?: boolean;
}

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

export interface JwtPayload {
  sub?: string;
  id?: string;
  username: string;
  email?: string;
  roles?: string[];
  ver?: string;
  jti?: string;
  aud?: string;
  pwdChangeRequired?: boolean;
}
