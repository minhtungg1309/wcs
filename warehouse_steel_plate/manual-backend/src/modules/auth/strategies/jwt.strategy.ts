import {
  JWT_STRATEGY_REPOSITORY,
  type JwtStrategyRepository,
} from '../repositories/jwt.repository.interface.js';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { jwtOptions } from '../../../config/jwt.config.js';
import type {
  AuthenticatedUser,
  JwtPayload,
} from '../types/authenticated-user.interface.js';
import { TokenRevocationService } from '../services/token-revocation.service.js';
import {
  extractAccessToken,
  type TokenSource,
} from '../utils/token-extractor.util.js';

/**
 * An HTTP request, or the stand-in the realtime gateway builds for a socket
 * ticket, which names the HTTP session it was issued from.
 */
export interface TokenRequest extends TokenSource {
  parentTokenHash?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @Inject(JWT_STRATEGY_REPOSITORY)
    private readonly repository: JwtStrategyRepository,
    private readonly tokenRevocationService: TokenRevocationService,
  ) {
    super({
      jwtFromRequest: extractAccessToken,
      ignoreExpiration: false,
      secretOrKey: jwtOptions(configService).secret,
      passReqToCallback: true,
    });
  }

  async validate(
    req: TokenRequest,
    payload: JwtPayload,
  ): Promise<AuthenticatedUser> {
    // Must use the same extractor as passport, or a cookie-borne token would
    // skip the revocation check below.
    const rawToken = extractAccessToken(req);
    const accountId = payload.sub || payload.id;
    if (!accountId) {
      throw new UnauthorizedException('Token không hợp lệ (thiếu user id)');
    }
    if (!rawToken) {
      throw new UnauthorizedException('Thiếu token xác thực');
    }

    if (
      await this.tokenRevocationService.isTokenRevoked(
        rawToken,
        accountId,
        payload.ver,
        req.parentTokenHash,
      )
    ) {
      throw new UnauthorizedException(
        'Token đã bị thu hồi hoặc phiên đã đăng xuất',
      );
    }

    if (payload.aud !== 'api')
      throw new UnauthorizedException('Token không dành cho HTTP API');
    const account = await this.repository.findAccountForValidation(accountId);

    if (!account || !account.is_active || account.is_deleted) {
      throw new UnauthorizedException(
        'Tài khoản không tồn tại hoặc đã bị khóa',
      );
    }

    return {
      id: account.id,
      mustChangePassword: payload.pwdChangeRequired === true,
      code: account.code,
      username: account.username,
      name: account.name || account.username,
      email: account.email,
      roles: account.roles.filter((code) => code.length > 0),
      permissions: account.permissions,
    };
  }
}
