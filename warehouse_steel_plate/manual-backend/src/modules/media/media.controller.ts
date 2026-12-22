import {
  Controller,
  Get,
  Post,
  Delete,
  Query,
  UseInterceptors,
  UploadedFile,
  Body,
  Req,
  Res,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { MediaService } from './media.service.js';
import { SkipResponse } from '../../common/decorators/skip-response.decorator.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';

@ApiTags('Media')
@Controller('media')
export class MediaController {
  constructor(private mediaService: MediaService) {}

  // Authenticated by the global guard via Bearer header or the accessToken
  // session cookie (browsers cannot attach headers to <img>/<a> requests).
  @Get('file/*')
  @SkipResponse()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Xem / tải file từ MinIO qua backend (cần đăng nhập)',
  })
  async streamFile(@Req() req: any, @Res() res: any) {
    const url = req.originalUrl || req.url || '';
    const fileIndex = url.indexOf('/file/');
    const rawPath =
      fileIndex !== -1
        ? url.substring(fileIndex + 6).split('?')[0]
        : (req.params as any)[0] || '';
    if (!rawPath) {
      throw new BadRequestException('Đường dẫn file không hợp lệ');
    }
    await this.mediaService.streamFile(decodeURIComponent(rawPath), res);
  }

  @Get('manual-wms-docs/*')
  @SkipResponse()
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Xem / tải file trực tiếp theo tên bucket (cần đăng nhập)',
  })
  async streamFileByBucket(@Req() req: any, @Res() res: any) {
    const url = req.originalUrl || req.url || '';
    const bucketIndex = url.indexOf('/manual-wms-docs/');
    const rawPath =
      bucketIndex !== -1
        ? url.substring(bucketIndex + 17).split('?')[0]
        : (req.params as any)[0] || '';
    if (!rawPath) {
      throw new BadRequestException('Đường dẫn file không hợp lệ');
    }
    await this.mediaService.streamFile(decodeURIComponent(rawPath), res);
  }

  @Post('upload')
  @ApiBearerAuth('access-token')
  @Permissions('MEDIA:CREATE')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  async uploadFile(@UploadedFile() file: any, @Body('folder') folder?: string) {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file để tải lên');
    }
    return this.mediaService.uploadFile(file, folder || 'documents');
  }

  @Delete('file')
  @ApiBearerAuth('access-token')
  @Permissions('MEDIA:DELETE')
  async deleteFile(@Query('url') url: string) {
    if (!url) {
      throw new BadRequestException('Vui lòng cung cấp URL file cần xóa');
    }
    await this.mediaService.deleteFile(url);
    return {
      message: 'Xóa file thành công',
    };
  }
}
