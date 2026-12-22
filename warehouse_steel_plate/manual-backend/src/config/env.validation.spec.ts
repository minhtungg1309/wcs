import { describe, expect, it } from 'vitest';
import { validateEnvironment } from './env.validation.js';

describe('environment validation', () => {
  it('allows defaults when ports are not configured', () => {
    expect(validateEnvironment({})).toEqual({});
  });

  it('preserves valid configuration and unrelated environment variables', () => {
    const env = { PORT: '3200', MINIO_PORT: '9000', NODE_ENV: 'test' };
    expect(validateEnvironment(env)).toBe(env);
  });

  it.each(['', 'abc', '0', '-1', '65536', '3.5'])(
    'rejects invalid port %j',
    (value) => {
      expect(() => validateEnvironment({ PORT: value })).toThrow('PORT');
      expect(() => validateEnvironment({ MINIO_PORT: value })).toThrow(
        'MINIO_PORT',
      );
    },
  );
});
