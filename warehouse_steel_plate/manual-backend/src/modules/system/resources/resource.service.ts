import { normalizeCode } from '../../../common/utils/normalize-code.util.js';
import {
  RESOURCE_REPOSITORY,
  type ResourceRepository,
} from './repositories/resource.repository.interface.js';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';

@Injectable()
export class ResourceService {
  constructor(
    @Inject(RESOURCE_REPOSITORY)
    private readonly repository: ResourceRepository,
  ) {}

  async findAll(page = 1, limit = 100) {
    const skip = (page - 1) * limit;
    const where = {};

    const [total, resources] = await Promise.all([
      this.repository.countMatching(where),
      this.repository.findMatching(where, skip, limit),
    ]);

    return {
      status: 'success',
      elements: resources,
      total,
      page,
      limit,
    };
  }

  async findOne(id: string) {
    const resource = await this.repository.findById(id);

    if (!resource) {
      throw new NotFoundException('Không tìm thấy tài nguyên');
    }

    return {
      status: 'success',
      elements: resource,
    };
  }

  async create(body: { code: string; name: string; description?: string }) {
    const resource = await this.repository.create({
      ...body,
      code: normalizeCode(body.code),
    });

    return {
      status: 'success',
      message: 'Tạo tài nguyên thành công',
      elements: resource,
    };
  }

  async update(
    id: string,
    body: { code?: string; name?: string; description?: string },
  ) {
    const resource = await this.repository.update(id, {
      ...body,
      ...(body.code !== undefined && { code: normalizeCode(body.code) }),
    });

    return {
      status: 'success',
      message: 'Cập nhật tài nguyên thành công',
      elements: resource,
    };
  }

  async delete(id: string) {
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Xóa tài nguyên thành công',
    };
  }
}
