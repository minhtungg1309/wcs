import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from './password.util.js';

describe('password.util', () => {
  it('hashes passwords using bcrypt format ($2a$ or $2b$)', async () => {
    const raw = 'mySecretPassword123';
    const hash = await hashPassword(raw);

    expect(hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    expect(await verifyPassword(raw, hash)).toBe(true);
  });

  it('rejects incorrect passwords with bcrypt', async () => {
    const hash = await hashPassword('correctPassword');
    expect(await verifyPassword('wrongPassword', hash)).toBe(false);
  });

  it('prevents pass-the-hash vulnerability (cannot use the hash string as password)', async () => {
    const hash = await hashPassword('anyPassword');
    expect(await verifyPassword(hash, hash)).toBe(false);
  });

  it('handles empty or missing inputs gracefully', async () => {
    expect(await verifyPassword('', '')).toBe(false);
    expect(await verifyPassword('abc', '')).toBe(false);
    expect(await verifyPassword('', 'hash')).toBe(false);
  });

  it('returns false instead of throwing for a malformed stored hash', async () => {
    expect(await verifyPassword('abc', 'not-a-bcrypt-hash')).toBe(false);
  });

  it('rejects passwords longer than 72 bytes', async () => {
    const hash = await hashPassword('a'.repeat(72));
    expect(await verifyPassword('a'.repeat(73), hash)).toBe(false);
  });

  it('resolves to a real boolean, never a pending Promise', async () => {
    const hash = await hashPassword('correctPassword');
    const result = verifyPassword('wrongPassword', hash);
    expect(result).toBeInstanceOf(Promise);
    expect(typeof (await result)).toBe('boolean');
  });
});
