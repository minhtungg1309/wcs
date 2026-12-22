import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import {
  TRAY_REPOSITORY,
  type TrayRepository,
} from './repositories/tray.repository.interface.js';
import {
  TRAY_TYPE_REPOSITORY,
  type TrayTypeRepository,
} from '../tray-types/repositories/tray-type.repository.interface.js';
import {
  MATERIAL_REPOSITORY,
  type MaterialRepository,
} from '../../materials/repositories/material.repository.interface.js';
import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../../warehouse/repositories/warehouse.repository.interface.js';
import { CreateTrayDto, UpdateTrayDto, QueryTrayDto, QueryInventoryReportDto, QueryInventoryTransactionsDto } from './tray.dto.js';

@Injectable()
export class TrayService {
  constructor(
    @Inject(TRAY_REPOSITORY)
    private readonly repository: TrayRepository,
    @Inject(TRAY_TYPE_REPOSITORY)
    private readonly trayTypeRepository: TrayTypeRepository,
    @Inject(MATERIAL_REPOSITORY)
    private readonly materialRepository: MaterialRepository,
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly warehouseRepository: WarehouseRepository,
  ) {}

  async findAll(query: QueryTrayDto) {
    const page = query.page ? Number(query.page) : 1;
    const limit = query.limit ? Number(query.limit) : 20;
    const skip = (page - 1) * limit;

    const filter = {
      search: query.search,
      warehouse_id: query.warehouse_id,
      tray_type_id: query.tray_type_id,
      material_specification_id: query.material_specification_id,
      status: query.status,
      is_empty: query.is_empty,
      in_storage: query.in_storage,
    };

    const [total, list] = await Promise.all([
      this.repository.countMatching(filter),
      this.repository.findMatching(filter, skip, limit),
    ]);

    return {
      status: 'success',
      elements: list,
      data: list,
      total,
      page,
      limit,
    };
  }

  async getInventoryReport(query: QueryInventoryReportDto) {
    const page = query.page ? Math.max(1, Number(query.page)) : 1;
    const limit = query.limit ? Math.max(1, Number(query.limit)) : 20;
    const skip = (page - 1) * limit;

    const { items, total } = await this.repository.findInventoryReport(
      {
        search: query.search,
        warehouse_id: query.warehouse_id,
        material_grade_id: query.material_grade_id,
        material_id: query.material_id,
        in_storage: query.in_storage,
      },
      skip,
      limit,
    );

    return {
      status: 'success',
      elements: items,
      data: items,
      total,
      page,
      limit,
    };
  }

  async getInventoryTransactions(query: QueryInventoryTransactionsDto) {
    const page = query.page ? Math.max(1, Number(query.page)) : 1;
    const limit = query.limit ? Math.max(1, Number(query.limit)) : 20;
    const skip = (page - 1) * limit;

    const { items, total } = await this.repository.findInventoryTransactions(
      {
        search: query.search,
        warehouse_id: query.warehouse_id,
        material_id: query.material_id,
        transaction_type: query.transaction_type,
        start_date: query.start_date,
        end_date: query.end_date,
      },
      skip,
      limit,
    );

    return {
      status: 'success',
      elements: items,
      data: items,
      total,
      page,
      limit,
    };
  }

  async findById(id: string) {
    const tray = await this.repository.findById(id);
    if (!tray) {
      throw new NotFoundException(`Không tìm thấy khay với ID: ${id}`);
    }
    return {
      status: 'success',
      elements: tray,
      data: tray,
    };
  }

  async create(dto: CreateTrayDto, username?: string) {
    if (dto.location_id?.trim()) {
      throw new BadRequestException(
        'Khay chỉ được gán ô lưu trữ khi hoàn thành lệnh nhập kho',
      );
    }

    const trayCode = dto.tray_code.trim().toUpperCase();
    const existing = await this.repository.findByCode(trayCode);
    if (existing) {
      throw new ConflictException(`Mã khay "${trayCode}" đã tồn tại`);
    }

    const [trayType, spec, warehouse] = await Promise.all([
      this.trayTypeRepository.findById(dto.tray_type_id),
      this.materialRepository.findSpecificationById(
        dto.material_specification_id,
      ),
      this.warehouseRepository.findWarehouseDetails(dto.warehouse_id),
    ]);

    if (!trayType) {
      throw new NotFoundException(
        `Không tìm thấy loại khay "${dto.tray_type_id}"`,
      );
    }
    if (!spec || spec.is_deleted) {
      throw new NotFoundException(
        `Không tìm thấy hoặc quy cách vật tư "${dto.material_specification_id}" không khả dụng`,
      );
    }
    if (!warehouse) {
      throw new NotFoundException(
        `Không tìm thấy kho với ID: ${dto.warehouse_id}`,
      );
    }

    // Kiểm tra kích thước khổ vật tư có vừa kích thước khay không
    const material = await this.materialRepository.findById(spec.material_id);
    if (material) {
      if (
        Number(material.width_mm) > Number(trayType.width_mm) ||
        Number(material.length_mm) > Number(trayType.length_mm)
      ) {
        throw new BadRequestException(
          `Khổ vật tư (${String(material.width_mm)}x${String(material.length_mm)}mm) vượt quá kích thước khay (${String(trayType.width_mm)}x${String(trayType.length_mm)}mm)`,
        );
      }
    }

    const totalSheets = Number(dto.total_sheets);
    if (!Number.isInteger(totalSheets) || totalSheets < 1) {
      throw new BadRequestException(
        'Số tấm nguyên trên khay phải lớn hơn hoặc bằng 1',
      );
    }
    if (
      spec.max_sheets_per_tray != null &&
      totalSheets > spec.max_sheets_per_tray
    ) {
      throw new BadRequestException(
        `Số tấm trên khay (${totalSheets}) vượt quá định mức tối đa của quy cách vật tư (${spec.max_sheets_per_tray} tấm/khay)`,
      );
    }

    const sheetWeight = Number(spec.weight_per_sheet_kg);
    const calculatedWeight =
      dto.current_weight_kg !== undefined && dto.current_weight_kg > 0
        ? dto.current_weight_kg
        : Number((totalSheets * sheetWeight).toFixed(2));

    if (calculatedWeight > Number(trayType.max_payload_kg)) {
      throw new BadRequestException(
        `Tải trọng hàng (${calculatedWeight}kg) vượt quá tải trọng tối đa cho phép của khay (${String(trayType.max_payload_kg)}kg)`,
      );
    }

    const created = await this.repository.create(
      {
        tray_code: trayCode,
        tray_type_id: dto.tray_type_id,
        warehouse_id: dto.warehouse_id,
        location_id: null,
        material_specification_id: dto.material_specification_id,
        status: dto.status || 'IDLE',
        total_sheets: totalSheets,
        current_weight_kg: calculatedWeight,
        created_by: username,
      },
      totalSheets > 0
        ? {
            note: 'Khởi tạo tồn kho ban đầu khi khai báo khay',
          }
        : undefined,
    );

    return {
      status: 'success',
      message: 'Khai báo khay thành công',
      data: created,
      elements: created,
    };
  }

  async update(id: string, dto: UpdateTrayDto, username?: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy khay với ID: ${id}`);
    }

    // 1. Kiểm tra mã khay trùng lặp nếu đổi mã
    if (
      dto.tray_code &&
      dto.tray_code.trim().toUpperCase() !== existing.tray_code
    ) {
      const code = dto.tray_code.trim().toUpperCase();
      const duplicate = await this.repository.findByCode(code);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException(`Mã khay "${code}" đã tồn tại`);
      }
    }

    // 2. Nghiệp vụ đổi loại quy cách vật tư của khay
    if (
      dto.material_specification_id &&
      dto.material_specification_id !== existing.material_specification_id
    ) {
      // Chỉ đổi được khi khay trống hoàn toàn (0 tấm, không phôi thừa)
      if (existing.total_sheets > 0) {
        throw new BadRequestException(
          `Không thể đổi quy cách vật tư vì khay đang có ${existing.total_sheets} tấm hàng. Chỉ đổi được khi khay rỗng hoàn toàn.`,
        );
      }
      const activeRemnants =
        await this.repository.countActiveRemnantsOnTray(id);
      if (activeRemnants > 0) {
        throw new BadRequestException(
          `Không thể đổi quy cách vật tư vì khay đang có ${activeRemnants} phôi thừa chưa giải phóng.`,
        );
      }

      const newSpec = await this.materialRepository.findSpecificationById(
        dto.material_specification_id,
      );
      if (!newSpec || newSpec.is_deleted) {
        throw new NotFoundException('Quy cách vật tư mới không tồn tại hoặc đã bị xóa');
      }

      // Kiểm tra kích thước khổ quy cách mới có vừa khay không
      const material = await this.materialRepository.findById(
        newSpec.material_id,
      );
      const trayType = await this.trayTypeRepository.findById(
        existing.tray_type_id,
      );
      if (material && trayType) {
        if (
          Number(material.width_mm) > Number(trayType.width_mm) ||
          Number(material.length_mm) > Number(trayType.length_mm)
        ) {
          throw new BadRequestException(
            `Khổ vật tư mới (${String(material.width_mm)}x${String(material.length_mm)}mm) vượt quá kích thước khay (${String(trayType.width_mm)}x${String(trayType.length_mm)}mm)`,
          );
        }
      }
    }

    // 2.5. Kiểm tra loại khay mới nếu đổi tray_type_id
    if (dto.tray_type_id && dto.tray_type_id !== existing.tray_type_id) {
      const newTrayType = await this.trayTypeRepository.findById(
        dto.tray_type_id,
      );
      if (!newTrayType) {
        throw new NotFoundException(
          `Không tìm thấy loại khay "${dto.tray_type_id}"`,
        );
      }
      if (Number(existing.current_weight_kg) > Number(newTrayType.max_payload_kg)) {
        throw new BadRequestException(
          `Tải trọng hàng hiện tại (${String(existing.current_weight_kg)}kg) vượt quá tải trọng tối đa của loại khay mới (${String(newTrayType.max_payload_kg)}kg)`,
        );
      }
      const effectiveSpecId =
        dto.material_specification_id || existing.material_specification_id;
      const spec =
        await this.materialRepository.findSpecificationById(effectiveSpecId);
      const material = spec
        ? await this.materialRepository.findById(spec.material_id)
        : null;
      if (
        material &&
        (Number(material.width_mm) > Number(newTrayType.width_mm) ||
          Number(material.length_mm) > Number(newTrayType.length_mm))
      ) {
        throw new BadRequestException(
          `Khổ vật tư (${String(material.width_mm)}x${String(material.length_mm)}mm) vượt quá kích thước loại khay mới (${String(newTrayType.width_mm)}x${String(newTrayType.length_mm)}mm)`,
        );
      }
    }

    // 3. Không cho phép đổi vị trí lưu trữ trực tiếp qua PUT /trays/:id (phải đi qua luồng lệnh Nhập/Xuất để đảm bảo đẩy/kéo dồn & lịch sử)
    if (
      dto.location_id !== undefined &&
      dto.location_id !== existing.location_id
    ) {
      throw new BadRequestException(
        'Không thể đổi vị trí lưu trữ trực tiếp trên khay. Vui lòng tạo lệnh Nhập/Xuất khay để đảm bảo đúng quy tắc đẩy/kéo dồn và lưu lịch sử.',
      );
    }

    const updated = await this.repository.update(id, {
      ...(dto.tray_code && { tray_code: dto.tray_code.trim().toUpperCase() }),
      ...(dto.tray_type_id && { tray_type_id: dto.tray_type_id }),
      ...(dto.material_specification_id && {
        material_specification_id: dto.material_specification_id,
      }),
      ...(dto.status && { status: dto.status }),
      updated_by: username,
    });

    return {
      status: 'success',
      message: 'Cập nhật thông tin khay thành công',
      data: updated,
      elements: updated,
    };
  }

  async delete(id: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy khay với ID: ${id}`);
    }

    if (existing.total_sheets > 0) {
      throw new BadRequestException(
        `Không thể xóa khay "${existing.tray_code}" vì đang có ${existing.total_sheets} tấm hàng trên khay`,
      );
    }

    const remnants = await this.repository.countActiveRemnantsOnTray(id);
    if (remnants > 0) {
      throw new BadRequestException(
        `Không thể xóa khay "${existing.tray_code}" vì đang có ${remnants} phôi thừa`,
      );
    }

    await this.repository.delete(id);

    return {
      status: 'success',
      message: `Đã xóa khay "${existing.tray_code}"`,
    };
  }
}
