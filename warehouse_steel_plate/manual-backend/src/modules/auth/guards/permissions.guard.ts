import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from '../auth.service.js';
import {
  PERMISSIONS_KEY,
  SELF_PARAM_KEY,
} from '../decorators/permissions.decorator.js';
import { hasAllPermissions } from '../utils/permission-match.util.js';
import type { AuthenticatedRequest } from '../types/authenticated-user.interface.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const required = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const { user } = request;
    if (!user?.id) throw new UnauthorizedException();
    const selfParam = this.reflector.getAllAndOverride<string | undefined>(
      SELF_PARAM_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (selfParam && request.params?.[selfParam] === user.id) return true;
    // Current grants, never stale token claims: JwtStrategy reads them from the
    // database on this same request; fall back to a fresh read otherwise.
    const granted =
      user.permissions ?? (await this.auth.getUserPermissions(user.id));
    return hasAllPermissions(granted, required);
  }
}
