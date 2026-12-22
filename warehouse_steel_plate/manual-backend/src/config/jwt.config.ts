import { ConfigService } from '@nestjs/config';

const DEFAULT_JWT_EXPIRES_IN = '7d';
const DURATION_UNITS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
  w: 604800,
};

/** Parses JWT_EXPIRES_IN (plain seconds or 30m, 2h, 7d...) into seconds. */
export function parseJwtDuration(value: unknown): number {
  const duration = String(value ?? DEFAULT_JWT_EXPIRES_IN);
  const match = /^([1-9]\d*)(s|m|h|d|w)?$/.exec(duration);
  const seconds = match
    ? Number(match[1]) * DURATION_UNITS[match[2] ?? 's']!
    : NaN;
  if (!Number.isSafeInteger(seconds) || seconds <= 0)
    throw new Error(
      'JWT_EXPIRES_IN must be positive seconds or a duration such as 30m, 2h, 7d',
    );
  return seconds;
}

/**
 * Lifetime of an access token, read from the environment. Used where no
 * ConfigService is at hand (e.g. inside a database transaction helper).
 */
export function jwtLifetimeSeconds(): number {
  const configured = process.env.JWT_EXPIRES_IN;
  return parseJwtDuration(configured?.trim() ? configured : undefined);
}

/** Shared by token signing and verification; durations are normalized to seconds. */
export function jwtOptions(config: ConfigService) {
  const secret = config.get<string>('JWT_SECRET');
  if (typeof secret !== 'string' || !secret.trim())
    throw new Error('JWT_SECRET is required');
  const seconds = parseJwtDuration(
    config.get<string | number>('JWT_EXPIRES_IN'),
  );
  return { secret, signOptions: { expiresIn: seconds } };
}
