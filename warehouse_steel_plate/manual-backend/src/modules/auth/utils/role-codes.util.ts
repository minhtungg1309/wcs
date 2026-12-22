interface AccountRoleLink {
  role: { code: string | null };
}

/** Codes of the roles an account is assigned. */
export function activeRoleCodes(links: readonly AccountRoleLink[]): string[] {
  return links
    .map((link) => link.role.code)
    .filter((code): code is string => typeof code === 'string' && code !== '');
}
