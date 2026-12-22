import { normalizeCode } from '../../../common/utils/normalize-code.util.js';
import {
  ACTION_REPOSITORY,
  type ActionRepository,
} from './repositories/action.repository.interface.js';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';

@Injectable()
export class ActionService {
  constructor(
    @Inject(ACTION_REPOSITORY) private readonly repository: ActionRepository,
  ) {}

  async findAll() {
    const actions = await this.repository.findAll();

    return {
      status: 'success',
      elements: actions,
    };
  }

  async findOne(id: string) {
    const action = await this.repository.findById(id);

    if (!action) {
      throw new NotFoundException('Không tìm thấy hành động');
    }

    return {
      status: 'success',
      elements: action,
    };
  }

  async create(body: { code: string; name: string }) {
    const action = await this.repository.create({
      ...body,
      code: normalizeCode(body.code),
    });

    return {
      status: 'success',
      message: 'Tạo hành động thành công',
      elements: action,
    };
  }

  async update(id: string, body: { code?: string; name?: string }) {
    const action = await this.repository.update(id, {
      ...body,
      ...(body.code !== undefined && { code: normalizeCode(body.code) }),
    });

    return {
      status: 'success',
      message: 'Cập nhật hành động thành công',
      elements: action,
    };
  }

  async delete(id: string) {
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Xóa hành động thành công',
    };
  }
}
