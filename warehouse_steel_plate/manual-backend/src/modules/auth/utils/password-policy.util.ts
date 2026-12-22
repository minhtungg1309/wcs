import { BadRequestException } from '@nestjs/common';

/** Production default when PASSWORD_MIN_LENGTH is not configured. */
const DEFAULT_MIN_LENGTH = 12;
/** bcrypt ignores everything after 72 bytes, so longer passwords cannot work. */
export const MAX_PASSWORD_BYTES = 72;

/** Minimum password length; set PASSWORD_MIN_LENGTH=1 to relax it in dev/test. */
export function passwordMinLength(): number {
  const configured = Number(process.env.PASSWORD_MIN_LENGTH);
  return Number.isInteger(configured) && configured >= 1
    ? configured
    : DEFAULT_MIN_LENGTH;
}

/** Rejects a password the current policy (or bcrypt) cannot accept. */
export function assertPasswordAllowed(
  password: string | undefined,
): asserts password is string {
  const min = passwordMinLength();
  if (
    !password ||
    password.length < min ||
    Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    throw new BadRequestException(
      min > 1
        ? `Mật khẩu phải có ít nhất ${min} ký tự và tối đa ${MAX_PASSWORD_BYTES} byte`
        : `Mật khẩu không được để trống và tối đa ${MAX_PASSWORD_BYTES} byte`,
    );
  }
}
