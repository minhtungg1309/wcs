import { applyDecorators, SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';
export const SELF_PARAM_KEY = 'permissionsSelfParam';

/** All declared permission codes must be granted to the current account. */
export const Permissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * Like @Permissions, but waived when the route parameter `param` is the
 * current account's id: anyone may act on their own record.
 */
export const PermissionsUnlessSelf = (
  param: string,
  ...permissions: string[]
) =>
  applyDecorators(
    SetMetadata(PERMISSIONS_KEY, permissions),
    SetMetadata(SELF_PARAM_KEY, param),
  );
