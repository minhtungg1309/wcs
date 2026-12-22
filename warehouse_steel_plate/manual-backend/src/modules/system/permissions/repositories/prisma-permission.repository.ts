import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import type { PermissionRepository } from './permission.repository.interface.js';
import type {
  ResourceRecord,
  ActionRecord,
  PermissionRecord,
} from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaPermissionRepository implements PermissionRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async countMatching(where: any): Promise<number> {
    return this.prisma.permission.count({ where });
  }

  async findMatching(
    where: any,
    skip: number,
    limit: number,
  ): Promise<
    ({ resource: ResourceRecord; action: ActionRecord } & PermissionRecord)[]
  > {
    return this.prisma.permission.findMany({
      where,
      skip,
      take: limit,
      orderBy: { code: 'asc' },
      include: {
        resource: true,
        action: true,
      },
    });
  }

  async findById(
    id: string,
  ): Promise<
    | ({ resource: ResourceRecord; action: ActionRecord } & PermissionRecord)
    | null
  > {
    return this.prisma.permission.findUnique({
      where: { id },
      include: {
        resource: true,
        action: true,
      },
    });
  }

  async create(body: {
    code: string;
    resource_id: string;
    action_id: string;
  }): Promise<PermissionRecord> {
    return this.prisma.permission.create({
      data: {
        code: body.code,
        resource_id: body.resource_id,
        action_id: body.action_id,
      },
    });
  }

  async update(
    id: string,
    body: {
      code?: string | undefined;
      resource_id?: string | undefined;
      action_id?: string | undefined;
    },
  ): Promise<PermissionRecord> {
    return this.prisma.permission.update({
      where: { id },
      data: body,
    });
  }

  async softDelete(id: string): Promise<PermissionRecord> {
    return this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { permission_id: id } });
      await tx.menuPermission.deleteMany({ where: { permission_id: id } });
      return tx.permission.delete({ where: { id } });
    });
  }
}
