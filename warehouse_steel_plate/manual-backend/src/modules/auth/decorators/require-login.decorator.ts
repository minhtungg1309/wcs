import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';

/**
 * Documents that a route needs a bearer token. Authentication itself is done
 * once by the global PolicyAuthGuard for every route not marked @Public().
 */
export function RequireLogin() {
  return applyDecorators(ApiBearerAuth('access-token'));
}
