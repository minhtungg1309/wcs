import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { MediaController } from './media.controller.js';

describe('MediaController', () => {
  let controller: MediaController;
  let mockMediaService: any;

  beforeEach(() => {
    mockMediaService = {
      uploadFile: vi
        .fn()
        .mockImplementation((file: any, folder = 'documents') =>
          Promise.resolve({
            file_name: file.originalname,
            file_url: `http://localhost:9000/bucket/${folder}/${file.originalname}`,
            url: `http://localhost:9000/bucket/${folder}/${file.originalname}`,
            path: `http://localhost:9000/bucket/${folder}/${file.originalname}`,
            file_size: file.size,
            file_type: file.mimetype,
            object_name: `${folder}/${file.originalname}`,
          }),
        ),
    };

    controller = new MediaController(mockMediaService);
  });

  describe('uploadFile', () => {
    const mockFile = {
      originalname: 'hoa_don.pdf',
      buffer: Buffer.from('mock-data'),
      size: 512,
      mimetype: 'application/pdf',
    };

    it('should upload file successfully with specified folder', async () => {
      const res = await controller.uploadFile(mockFile, 'custom-folder');

      expect(res).toBeDefined();
      expect(mockMediaService.uploadFile).toHaveBeenCalledWith(
        mockFile,
        'custom-folder',
      );
      expect(res.file_name).toBe('hoa_don.pdf');
    });

    it('should default folder to "documents" if folder is empty or not provided', async () => {
      const res = await controller.uploadFile(mockFile, undefined);

      expect(mockMediaService.uploadFile).toHaveBeenCalledWith(
        mockFile,
        'documents',
      );
      expect(res.object_name).toContain('documents/');
    });

    it('should throw BadRequestException if file is missing', async () => {
      await expect(controller.uploadFile(null as any)).rejects.toThrow(
        BadRequestException,
      );
      await expect(controller.uploadFile(undefined as any)).rejects.toThrow(
        'Vui lòng chọn file để tải lên',
      );
    });
  });

});
