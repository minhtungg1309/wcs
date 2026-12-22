import {
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isObservable, lastValueFrom } from 'rxjs';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../types/authenticated-user.interface.js';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { stripApiPrefix } from '../utils/request-path.util.js';

/**
 * Routes a session may still use while its password must be changed: read
 * its own identity, change the password, or log out.
 */
export function allowedDuringPasswordChange(
  method: string,
  path: string,
  userId: string,
): boolean {
  const own = encodeURIComponent(userId);
  switch (method) {
    case 'GET':
      return (
        path === '/authorization/me' || path === `/accounts/${own}/profile`
      );
    case 'PATCH':
      return path === `/accounts/update_password/${own}`;
    case 'POST':
      return (
        path === '/authorization/logout' || path === '/authorization/logout-all'
      );
    default:
      return false;
  }
}

/**
 * Global authentication: every HTTP route requires a valid token unless it is
 * explicitly marked with @Public(). A route that forgets its decorators is
 * therefore closed, not open.
 */
@Injectable()
export class PolicyAuthGuard extends JwtAuthGuard {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const activation = super.canActivate(context);
    const authenticated = isObservable(activation)
      ? await lastValueFrom(activation)
      : await activation;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (authenticated && request.user?.mustChangePassword)
      this.assertPasswordChangeRoute(request, request.user);
    return authenticated;
  }

  private assertPasswordChangeRoute(
    request: AuthenticatedRequest,
    user: AuthenticatedUser,
  ): void {
    const path = stripApiPrefix(request.path);
    if (!allowedDuringPasswordChange(request.method, path, user.id))
      throw new ForbiddenException(
        'Bạn phải đổi mật khẩu trước khi tiếp tục sử dụng hệ thống',
      );
  }
}
