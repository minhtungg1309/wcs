/** Treats legacy `X_READ` and `x:read` grants as `X:READ`. */
export function normalizePermission(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/_(CREATE|READ|UPDATE|DELETE|VIEW|EXECUTE|APPROVE)$/, ':$1');
}

/** True when every required permission is among the granted codes. */
export function hasAllPermissions(
  granted: readonly string[],
  required: readonly string[],
): boolean {
  const normalized = new Set(granted.map(normalizePermission));
  return required.every((code) => normalized.has(normalizePermission(code)));
}
