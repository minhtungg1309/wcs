import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { MediaService } from './media.service.js';

describe('media download failures', () => {
  function serviceWith(client: object) {
    const service = new MediaService(new ConfigService());
    Object.defineProperty(service, 'minioClient', { value: client });
    return service;
  }
  it('passes a missing object to the global filter as a public 404', async () => {
    const service = serviceWith({
      statObject: vi.fn().mockRejectedValue({ code: 'NotFound' }),
    });
    await expect(
      service.streamFile('missing.pdf', { headersSent: false }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('does not send storage internals directly to the client', async () => {
    const service = serviceWith({
      statObject: vi
        .fn()
        .mockRejectedValue(new Error('private storage credentials')),
    });
    await expect(
      service.streamFile('private.pdf', { headersSent: false }),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
  it('does not set file headers when opening the stream fails', async () => {
    const service = serviceWith({
      statObject: vi.fn().mockResolvedValue({ size: 100, metaData: {} }),
      getObject: vi.fn().mockRejectedValue(new Error('Connection lost')),
    });
    const response = { headersSent: false, setHeader: vi.fn() };
    await expect(
      service.streamFile('file.pdf', response),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(response.setHeader).not.toHaveBeenCalled();
  });
});
