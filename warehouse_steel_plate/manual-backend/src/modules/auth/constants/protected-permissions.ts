import { normalizePermission } from '../utils/permission-match.util.js';

/** These grants keep account and role administration recoverable. */
export const PROTECTED_PERMISSIONS = new Set([
  'ACCOUNT:CREATE',
  'ACCOUNT:READ',
  'ACCOUNT:UPDATE',
  'ACCOUNT:DELETE',
  'ROLE:CREATE',
  'ROLE:READ',
  'ROLE:UPDATE',
  'ROLE:DELETE',
  'PERMISSION:READ',
]);

export function isProtectedPermission(code: string): boolean {
  return PROTECTED_PERMISSIONS.has(normalizePermission(code));
}
