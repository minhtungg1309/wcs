import { PrismaModule } from '../../database/prisma.module.js';
import { AUTH_REPOSITORY } from './repositories/auth.repository.interface.js';
import { PrismaAuthRepository } from './repositories/prisma-auth.repository.js';
import { JWT_STRATEGY_REPOSITORY } from './repositories/jwt.repository.interface.js';
import { PrismaJwtStrategyRepository } from './repositories/prisma-jwt.repository.js';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { jwtOptions } from '../../config/jwt.config.js';
import { PolicyAuthGuard } from './guards/policy-auth.guard.js';
import { PermissionsGuard } from './guards/permissions.guard.js';

import { JwtStrategy } from './strategies/jwt.strategy.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TokenRevocationService } from './services/token-revocation.service.js';
import { WarehouseScopeGuard } from './guards/warehouse-scope.guard.js';
import { WarehouseAccessRepository } from './repositories/warehouse-access.repository.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: jwtOptions,
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController],
  providers: [
    {
      provide: AUTH_REPOSITORY,
      useClass: PrismaAuthRepository,
    },
    { provide: JWT_STRATEGY_REPOSITORY, useClass: PrismaJwtStrategyRepository },
    AuthService,
    TokenRevocationService,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    PolicyAuthGuard,
    PermissionsGuard,
    WarehouseAccessRepository,
    WarehouseScopeGuard,
    { provide: APP_GUARD, useExisting: PolicyAuthGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: APP_GUARD, useExisting: WarehouseScopeGuard },
  ],
  exports: [
    AuthService,
    JwtAuthGuard,
    RolesGuard,
    PermissionsGuard,
    TokenRevocationService,
    WarehouseAccessRepository,
    JwtModule,
    JwtStrategy,
  ],
})
export class AuthModule {}
