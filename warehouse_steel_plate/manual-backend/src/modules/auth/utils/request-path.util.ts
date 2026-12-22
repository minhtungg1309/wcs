/** Request path without the global `/api` prefix, as routes are declared. */
export function stripApiPrefix(path: string): string {
  return path.replace(/^\/api(?=\/|$)/, '');
}
