import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import { Prisma } from '../../../../generated/prisma-client/index.js';
import type { ActionRepository } from './action.repository.interface.js';
import type { ActionRecord } from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaActionRepository implements ActionRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async findAll(): Promise<ActionRecord[]> {
    return this.prisma.action.findMany({
      orderBy: { code: 'asc' },
    });
  }

  async findById(id: string): Promise<ActionRecord | null> {
    return this.prisma.action.findUnique({
      where: { id },
    });
  }

  async create(body: { code: string; name: string }): Promise<ActionRecord> {
    return this.prisma.action.create({
      data: {
        code: body.code,
        name: body.name,
      },
    });
  }

  async update(
    id: string,
    body: {
      code?: string | undefined;
      name?: string | undefined;
    },
  ): Promise<ActionRecord> {
    return this.prisma.action.update({
      where: { id },
      data: body,
    });
  }

  async softDelete(id: string): Promise<ActionRecord> {
    try {
      return await this.prisma.action.delete({
        where: { id },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException('Không thể xóa hành động đang được gán cho quyền');
      }
      throw error;
    }
  }
}
