import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { SuggestInboundDto, SuggestOutboundDto } from './tray-movement.dto.js';

it('accepts an inbound suggestion request containing only the tray', async () => {
  const trayId = '286aca5a-321c-4888-bcf3-bc4a771f5b48';
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  await expect(pipe.transform({ tray_id: trayId }, { type: 'body', metatype: SuggestInboundDto }))
    .resolves.toMatchObject({ tray_id: trayId });
});

describe('SuggestOutboundDto', () => {
  const trayId = '286aca5a-321c-4888-bcf3-bc4a771f5b48';
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const parse = (body: Record<string, string>) =>
    pipe.transform(body, { type: 'body', metatype: SuggestOutboundDto });

  it('accepts an explicitly selected tray', async () => {
    await expect(parse({ tray_id: trayId })).resolves.toMatchObject({
      tray_id: trayId,
    });
  });

  it('rejects requests that do not specify a tray', async () => {
    await expect(parse({})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects the retired material specification selector', async () => {
    await expect(
      parse({ material_specification_id: trayId }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      parse({ tray_id: trayId, material_specification_id: trayId }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
