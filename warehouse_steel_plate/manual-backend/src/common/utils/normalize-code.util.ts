/** Catalogue codes (permissions, resources, actions) are trimmed upper-case. */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}
