import * as bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;

/**
 * Hashes a password using bcrypt.
 *
 * Async so hashing is chunked and does not block the event loop for the
 * whole duration (~50-100ms), keeping other requests responsive.
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/**
 * Verifies a password against a stored bcrypt hash.
 *
 * Returns a Promise: callers MUST await it. A non-awaited Promise is truthy
 * and would accept any password.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (!password || !storedHash || Buffer.byteLength(password, 'utf8') > 72) {
    return false;
  }

  try {
    return await bcrypt.compare(password, storedHash);
  } catch {
    return false;
  }
}
