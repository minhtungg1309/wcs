import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma.module.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';
import { ACCOUNT_REPOSITORY } from './repositories/account.repository.interface.js';
import { PrismaAccountRepository } from './repositories/prisma-account.repository.js';

@Module({
  imports: [PrismaModule],
  controllers: [AccountController],
  providers: [
    AccountService,
    { provide: ACCOUNT_REPOSITORY, useClass: PrismaAccountRepository },
  ],
  exports: [AccountService],
})
export class AccountModule {}
