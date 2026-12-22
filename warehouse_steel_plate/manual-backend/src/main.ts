import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: true,
    credentials: true,
  });

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Swagger Documentation Setup
  const config = new DocumentBuilder()
    .setTitle('Manual WMS Monolith API')
    .setDescription(
      'Tài liệu API Hệ thống Quản lý Kho Thủ công (Manual WMS Monolith)',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description:
          'Nhập JWT access_token vào đây để test các API được bảo vệ',
        in: 'header',
      },
      'access-token',
    )
    .addTag('Authorization', 'Xác thực tài khoản & Phân quyền đăng nhập')
    .addTag('Accounts', 'Quản lý tài khoản người dùng & Gán vai trò, kho')
    .addTag('Roles', 'Quản lý vai trò (Roles) & Ma trận phân quyền')
    .addTag('Menus', 'Quản lý danh mục Menu hệ thống & Phân cấp cây Menu')
    .addTag('Permissions', 'Quản lý quyền hạn hệ thống (Permissions)')
    .addTag('Resources', 'Quản lý tài nguyên hệ thống (Resources)')
    .addTag(
      'Actions',
      'Quản lý các hành động phân quyền (Actions: CREATE, READ, UPDATE, DELETE...)',
    )
    .addTag('Warehouses', 'Quản lý thông tin kho hàng & bản đồ 2D/3D')
    .addTag('Warehouse Towers', 'Cấu hình module / tháp kho (Towers)')
    .addTag('Zone Types', 'Danh mục loại khu vực kho (Zone Types)')
    .addTag(
      'Materials (Vật liệu)',
      'Quản lý mác thép và nhóm phân loại vật liệu',
    )
    .addTag(
      'Materials & Specs (Vật tư & Quy cách độ dày)',
      'Quản lý danh mục vật tư thép tấm và quy cách độ dày tiêu chuẩn',
    )
    .addTag('Tray Types (Loại khay)', 'Quản lý chủng loại và thông số khay')
    .addTag(
      'Trays & Stock (Khay & Tồn kho trên khay)',
      'Quản lý khay chứa, phôi thép dư và biến động tồn kho',
    )
    .addTag(
      'Warehouse Nodes',
      'Cấu hình tọa độ ô vị trí & hướng di chuyển (Nodes)',
    )
    .addTag(
      'Warehouse Locations',
      'Quản lý vị trí lưu trữ hàng hóa (Locations)',
    )
    .addTag(
      'Jobs',
      'Lệnh thủ công xác nhận tức thì (Inbound, Outbound, Transfer)',
    )
    .addTag('Media', 'Tải tài liệu và chứng từ phiếu kho lên MinIO')
    .addTag('Notifications', 'Quản lý thông báo người dùng thời gian thực')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Manual WMS API Documentation',
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  const port = app.get(ConfigService).getOrThrow<number>('app.port');
  await app.listen(port, '0.0.0.0');
  console.log(
    `🚀 Manual WMS Monolith API is running on http://localhost:${port}/api`,
  );
  console.log(
    `📚 Swagger API Docs available at http://localhost:${port}/api/docs`,
  );
}
await bootstrap();
