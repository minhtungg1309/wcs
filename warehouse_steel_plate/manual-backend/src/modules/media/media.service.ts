import {
  Injectable,
  OnModuleInit,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Minio from 'minio';

@Injectable()
export class MediaService implements OnModuleInit {
  private minioClient: Minio.Client;
  private bucket: string;

  constructor(
    private configService: ConfigService,
  ) {
    this.bucket = this.configService.get<string>(
      'MINIO_BUCKET',
      'manual-wms-docs',
    );
    this.minioClient = new Minio.Client({
      endPoint: this.configService.get<string>('MINIO_ENDPOINT', 'localhost'),
      port: Number(this.configService.get<number>('MINIO_PORT', 9000)),
      useSSL: this.configService.get<string>('MINIO_USE_SSL') === 'true',
      accessKey: this.configService.get<string>('MINIO_ACCESS_KEY', 'admin'),
      secretKey: this.configService.get<string>(
        'MINIO_SECRET_KEY',
        'thaco@1234',
      ),
    });
  }

  async onModuleInit() {
    try {
      const exists = await this.minioClient.bucketExists(this.bucket);
      if (!exists) {
        await this.minioClient.makeBucket(this.bucket, 'us-east-1');
        console.log(`✅ MinIO bucket "${this.bucket}" created successfully`);
      }
      const policy = JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { AWS: ['*'] },
            Action: ['s3:GetObject'],
            Resource: [`arn:aws:s3:::${this.bucket}/*`],
          },
        ],
      });
      await this.minioClient.setBucketPolicy(this.bucket, policy);
    } catch (err) {
      console.warn(
        `⚠️ MinIO warning: Could not verify bucket "${this.bucket}":`,
        (err as any)?.message,
      );
    }
  }

  async uploadFile(file: any, folder = 'documents') {
    const timestamp = Date.now();
    const cleanFileName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    const cleanFolder =
      (folder || 'documents').replace(/^\/+|\/+$/g, '') || 'documents';
    const objectName = `${cleanFolder}/${timestamp}_${cleanFileName}`;

    try {
      await this.minioClient.putObject(
        this.bucket,
        objectName,
        file.buffer,
        file.size,
        { 'Content-Type': file.mimetype },
      );

      const appHost =
        this.configService.get<string>('APP_HOST') ||
        this.configService.get<string>('MINIO_ENDPOINT', 'localhost');
      const appPort = this.configService.get<number>('PORT', 3100);
      const fileUrl = `http://${appHost}:${appPort}/api/media/file/${objectName}`;

      return {
        file_name: file.originalname,
        file_url: fileUrl,
        url: fileUrl,
        path: fileUrl,
        file_size: file.size,
        file_type: file.mimetype,
        object_name: objectName,
        elements: {
          url: fileUrl,
        },
      };
    } catch (err) {
      throw new InternalServerErrorException(
        `Lỗi khi tải file lên MinIO: ${(err as any)?.message}`,
      );
    }
  }

  async streamFile(objectName: string, res: any) {
    try {
      let cleanObjectName = objectName.replace(/\/+/g, '/').replace(/^\/+/, '');
      if (cleanObjectName.startsWith(`${this.bucket}/`)) {
        cleanObjectName = cleanObjectName.slice(`${this.bucket}/`.length);
      }
      cleanObjectName = cleanObjectName.replace(/^\/+/, '');

      const stat = await this.minioClient.statObject(
        this.bucket,
        cleanObjectName,
      );
      const contentType =
        stat.metaData?.['content-type'] || 'application/octet-stream';

      const stream = await this.minioClient.getObject(
        this.bucket,
        cleanObjectName,
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', stat.size);
      // Private: authenticated content must not be stored by shared caches.
      res.setHeader('Cache-Control', 'private, max-age=86400');
      stream.on('error', () => {
        if (!res.headersSent) {
          res.removeHeader('Content-Length');
          res.removeHeader('Cache-Control');
          res.removeHeader('Content-Type');
          res.status(500).json({
            success: false,
            error: {
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Lỗi hệ thống. Vui lòng thử lại sau.',
            },
          });
        } else res.destroy();
      });
      stream.pipe(res);
    } catch (err: any) {
      if (!res.headersSent) {
        if (err.code === 'NotFound' || err.message?.includes('Not Found')) {
          throw new NotFoundException('File không tồn tại');
        } else {
          throw new InternalServerErrorException('Lỗi khi tải file');
        }
      }
    }
  }

  async deleteFile(fileUrlOrObjectName?: string | null): Promise<boolean> {
    if (!fileUrlOrObjectName) return false;
    try {
      let objectName = fileUrlOrObjectName.trim();

      if (
        objectName.startsWith('http://') ||
        objectName.startsWith('https://')
      ) {
        try {
          const parsed = new URL(objectName);
          const normalizedPath = parsed.pathname.replace(/\/+/g, '/');
          const prefix = `/${this.bucket}/`;
          const apiFilePrefix = '/api/media/file/';
          if (normalizedPath.startsWith(prefix)) {
            objectName = normalizedPath.slice(prefix.length);
          } else if (normalizedPath.startsWith(apiFilePrefix)) {
            objectName = normalizedPath.slice(apiFilePrefix.length);
          } else {
            return false;
          }
        } catch {
          return false;
        }
      }

      objectName = objectName.replace(/\/+/g, '/').replace(/^\/+/, '');
      if (objectName.startsWith(`${this.bucket}/`)) {
        objectName = objectName.slice(`${this.bucket}/`.length);
      }
      objectName = objectName.replace(/^\/+/, '');

      await this.minioClient.removeObject(this.bucket, objectName);
      console.log(`🗑️ Đã xóa file cũ trên MinIO: ${objectName}`);
      return true;
    } catch (err: any) {
      console.warn(
        `⚠️ MinIO warning: Không thể xóa file cũ "${fileUrlOrObjectName}":`,
        err?.message,
      );
      return false;
    }
  }
}
