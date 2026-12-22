import { afterEach, describe, expect, it, vi } from 'vitest';
import { revokeUserSessions } from './security-state.js';

describe('revokeUserSessions', () => {
  afterEach(() => vi.unstubAllEnvs());

  function capture() {
    const calls: unknown[][] = [];
    const database = {
      $executeRaw: vi.fn(
        (_strings: TemplateStringsArray, ...values: unknown[]) => {
          calls.push(values);
          return Promise.resolve(1);
        },
      ),
    };
    return { database, calls };
  }

  it('keeps the revocation marker for the configured token lifetime', async () => {
    vi.stubEnv('JWT_EXPIRES_IN', '30d');
    const { database, calls } = capture();
    const before = Date.now();

    await revokeUserSessions(database as never, 'user-1');

    const expiresAt = calls[1]![1] as Date;
    const thirtyDays = 30 * 86400 * 1000;
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + thirtyDays);
  });

  it('defaults to the 7-day JWT lifetime when unset', async () => {
    vi.stubEnv('JWT_EXPIRES_IN', '');
    const { database, calls } = capture();
    const before = Date.now();

    await revokeUserSessions(database as never, 'user-1');

    const expiresAt = (calls[1]![1] as Date).getTime();
    expect(expiresAt).toBeGreaterThanOrEqual(before + 7 * 86400 * 1000);
    expect(expiresAt).toBeLessThan(before + 8 * 86400 * 1000);
  });
});
