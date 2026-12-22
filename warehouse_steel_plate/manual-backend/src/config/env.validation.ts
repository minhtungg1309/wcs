/** Validate configured values without requiring optional external services at startup. */
export function validateEnvironment(env: Record<string, unknown>) {
  for (const key of ['PORT', 'MINIO_PORT']) {
    const value = env[key];
    if (value === undefined) continue;
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`${key} must be an integer between 1 and 65535`);
    }
  }
  return env;
}
