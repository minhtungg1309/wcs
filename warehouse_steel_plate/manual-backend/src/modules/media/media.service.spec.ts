import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InternalServerErrorException } from '@nestjs/common';
import { MediaService } from './media.service.js';

describe('MediaService', () => {
  let service: MediaService;
  let mockConfigService: any;
  let mockMinioClient: any;

  beforeEach(() => {
    mockConfigService = {
      get: vi.fn().mockImplementation((key: string, defaultVal: any) => {
        if (key === 'MINIO_BUCKET') return 'test-bucket';
        if (key === 'MINIO_ENDPOINT') return 'localhost';
        if (key === 'MINIO_PORT') return 9000;
        if (key === 'MINIO_USE_SSL') return 'false';
        if (key === 'MINIO_ACCESS_KEY') return 'admin';
        if (key === 'MINIO_SECRET_KEY') return 'thaco@1234';
        return defaultVal;
      }),
    };

    service = new MediaService(mockConfigService);

    mockMinioClient = {
      bucketExists: vi.fn().mockResolvedValue(true),
      makeBucket: vi.fn().mockResolvedValue(undefined),
      putObject: vi.fn().mockResolvedValue(undefined),
    };
    (service as any).minioClient = mockMinioClient;
  });

  describe('onModuleInit', () => {
    it('should check if bucket exists and not create bucket if it already exists', async () => {
      mockMinioClient.bucketExists.mockResolvedValue(true);

      await service.onModuleInit();

      expect(mockMinioClient.bucketExists).toHaveBeenCalledWith('test-bucket');
      expect(mockMinioClient.makeBucket).not.toHaveBeenCalled();
    });

    it('should create bucket if bucket does not exist', async () => {
      mockMinioClient.bucketExists.mockResolvedValue(false);

      await service.onModuleInit();

      expect(mockMinioClient.bucketExists).toHaveBeenCalledWith('test-bucket');
      expect(mockMinioClient.makeBucket).toHaveBeenCalledWith(
        'test-bucket',
        'us-east-1',
      );
    });

    it('should catch error gracefully if MinIO connection fails during bucket check', async () => {
      mockMinioClient.bucketExists.mockRejectedValue(
        new Error('Connection refused'),
      );

      await expect(service.onModuleInit()).resolves.not.toThrow();
    });
  });

  describe('uploadFile', () => {
    const mockFile = {
      originalname: 'bien_ban @#kiem_ke.pdf',
      buffer: Buffer.from('test-content'),
      size: 1024,
      mimetype: 'application/pdf',
    };

    it('should upload file to MinIO and return sanitized file metadata', async () => {
      const res = await service.uploadFile(mockFile, 'stock-pickings');

      expect(res).toBeDefined();
      expect(res.file_name).toBe('bien_ban @#kiem_ke.pdf');
      expect(res.file_size).toBe(1024);
      expect(res.file_type).toBe('application/pdf');
      expect(res.object_name).toContain('stock-pickings/');
      expect(res.object_name).toContain('bien_ban___kiem_ke.pdf');
      expect(res.file_url).toContain('/api/media/file/stock-pickings/');
      expect(mockMinioClient.putObject).toHaveBeenCalledWith(
        'test-bucket',
        res.object_name,
        mockFile.buffer,
        1024,
        { 'Content-Type': 'application/pdf' },
      );
    });

    it('should use default folder "documents" if folder parameter is not provided', async () => {
      const res = await service.uploadFile(mockFile);

      expect(res.object_name).toContain('documents/');
    });

    it('should throw InternalServerErrorException if MinIO putObject fails', async () => {
      mockMinioClient.putObject.mockRejectedValue(
        new Error('S3 access denied'),
      );

      await expect(service.uploadFile(mockFile)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

});
