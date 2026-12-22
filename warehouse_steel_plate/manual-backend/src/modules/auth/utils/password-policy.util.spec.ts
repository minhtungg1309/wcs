import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  assertPasswordAllowed,
  passwordMinLength,
} from './password-policy.util.js';

describe('password policy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('requires 12 characters when PASSWORD_MIN_LENGTH is not configured', () => {
    vi.stubEnv('PASSWORD_MIN_LENGTH', '');
    expect(passwordMinLength()).toBe(12);
    expect(() => assertPasswordAllowed('short')).toThrow(BadRequestException);
    expect(() => assertPasswordAllowed('long-enough-pw')).not.toThrow();
  });

  it('accepts any non-empty password when relaxed to 1 for dev/test', () => {
    vi.stubEnv('PASSWORD_MIN_LENGTH', '1');
    expect(() => assertPasswordAllowed('1')).not.toThrow();
    expect(() => assertPasswordAllowed('')).toThrow(BadRequestException);
    expect(() => assertPasswordAllowed(undefined)).toThrow(BadRequestException);
  });

  it('ignores invalid configuration and keeps the safe default', () => {
    for (const value of ['0', '-3', 'abc', '2.5']) {
      vi.stubEnv('PASSWORD_MIN_LENGTH', value);
      expect(passwordMinLength()).toBe(12);
    }
  });

  it('always rejects passwords bcrypt cannot hash fully', () => {
    vi.stubEnv('PASSWORD_MIN_LENGTH', '1');
    expect(() => assertPasswordAllowed('a'.repeat(73))).toThrow(
      BadRequestException,
    );
  });
});
