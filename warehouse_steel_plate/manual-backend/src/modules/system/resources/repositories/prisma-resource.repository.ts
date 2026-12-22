import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import { Prisma } from '../../../../generated/prisma-client/index.js';
import type { ResourceRepository } from './resource.repository.interface.js';
import type { ResourceRecord } from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaResourceRepository implements ResourceRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async countMatching(where: Record<string, unknown>): Promise<number> {
    return this.prisma.resource.count({ where });
  }

  async findMatching(
    where: Record<string, unknown>,
    skip: number,
    limit: number,
  ): Promise<ResourceRecord[]> {
    return this.prisma.resource.findMany({
      where,
      skip,
      take: limit,
      orderBy: { code: 'asc' },
    });
  }

  async findById(id: string): Promise<ResourceRecord | null> {
    return this.prisma.resource.findUnique({
      where: { id },
    });
  }

  async create(body: {
    code: string;
    name: string;
    description?: string | undefined;
  }): Promise<ResourceRecord> {
    return this.prisma.resource.create({
      data: {
        code: body.code,
        name: body.name,
        description: body.description,
      },
    });
  }

  async update(
    id: string,
    body: {
      code?: string | undefined;
      name?: string | undefined;
      description?: string | undefined;
    },
  ): Promise<ResourceRecord> {
    return this.prisma.resource.update({
      where: { id },
      data: body,
    });
  }

  async softDelete(id: string): Promise<ResourceRecord> {
    try {
      return await this.prisma.resource.delete({
        where: { id },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException('Không thể xóa tài nguyên đang có quyền tham chiếu');
      }
      throw error;
    }
  }
}
