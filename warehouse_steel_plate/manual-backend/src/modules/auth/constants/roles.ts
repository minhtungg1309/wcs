/**
 * Role code with full administrative authority. Every ADMIN check in the
 * system (guards, account rules, the last-admin invariant) relies on it.
 */
export const ADMIN_ROLE = 'ADMIN';

/** True when the given role codes include ADMIN. */
export function isAdmin(roles: readonly string[] | undefined): boolean {
  return roles?.includes(ADMIN_ROLE) === true;
}
