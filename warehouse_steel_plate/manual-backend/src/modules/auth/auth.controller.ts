import {
  Controller,
  Post,
  Body,
  Get,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBody } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import { RequireLogin } from './decorators/require-login.decorator.js';
import { Public } from './decorators/public.decorator.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { LoginAccountDto } from './dto/auth.dto.js';
import { TokenRevocationService } from './services/token-revocation.service.js';
import { extractAccessToken } from './utils/token-extractor.util.js';
import type { AuthenticatedUser } from './types/authenticated-user.interface.js';

/** The token PolicyAuthGuard already accepted for this request. */
function requestToken(req: Request): string {
  const token = extractAccessToken(req);
  if (!token) throw new UnauthorizedException('Thiếu token xác thực');
  return token;
}

@ApiTags('Authorization')
@Controller('authorization')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenRevocationService: TokenRevocationService,
  ) {}

  @Post()
  @Public()
  @ApiOperation({ summary: 'Đăng nhập hệ thống' })
  @ApiResponse({
    status: 201,
    description: 'Thông tin tài khoản và access token',
  })
  @ApiBody({ type: LoginAccountDto })
  login(@Body() body: LoginAccountDto) {
    return this.authService.login(body);
  }

  @Get('me')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy thông tin cá nhân, quyền và cây Menu' })
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user.id, {
      permissions: user.permissions,
      mustChangePassword: user.mustChangePassword,
    });
  }

  @Post('logout')
  @RequireLogin()
  @ApiOperation({ summary: 'Đăng xuất hệ thống' })
  async logout(@Req() req: Request) {
    await this.tokenRevocationService.revokeToken(requestToken(req));
    return { status: 'success', message: 'Đăng xuất thành công' };
  }

  @Post('logout-all')
  @RequireLogin()
  @ApiOperation({ summary: 'Đăng xuất tất cả phiên' })
  async logoutAll(@CurrentUser('id') userId: string) {
    await this.tokenRevocationService.revokeAllForUser(userId);
    return { status: 'success', message: 'Đã đăng xuất toàn bộ phiên' };
  }

  @Post('socket-token')
  @RequireLogin()
  @ApiOperation({ summary: 'Cấp vé ngắn hạn để kết nối realtime' })
  socketToken(@Req() req: Request) {
    return { token: this.authService.issueSocketToken(requestToken(req)) };
  }
}
