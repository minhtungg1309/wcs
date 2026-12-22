import { describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { jwtOptions } from './jwt.config.js';

describe('JWT configuration', () => {
  const secret = 'test-secret-for-jwt-configuration-only';
  it('requires an explicit secret', () => {
    expect(() => jwtOptions(new ConfigService({ JWT_SECRET: ' ' }))).toThrow(
      'JWT_SECRET',
    );
  });
  it('uses the configured duration consistently', () => {
    expect(
      jwtOptions(
        new ConfigService({ JWT_SECRET: secret, JWT_EXPIRES_IN: '2h' }),
      ),
    ).toEqual({ secret, signOptions: { expiresIn: 7200 } });
    expect(
      jwtOptions(
        new ConfigService({ JWT_SECRET: secret, JWT_EXPIRES_IN: '120' }),
      ).signOptions.expiresIn,
    ).toBe(120);
  });
  it.each(['0', '-1', 'invalid', '1.5h', '999999999999999999d'])(
    'rejects invalid duration %s',
    (duration) => {
      expect(() =>
        jwtOptions(
          new ConfigService({ JWT_SECRET: secret, JWT_EXPIRES_IN: duration }),
        ),
      ).toThrow('JWT_EXPIRES_IN');
    },
  );
});
