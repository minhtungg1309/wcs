import { describe, expect, it } from 'vitest';
import { normalizeResponse } from './response.interceptor.js';

describe('response normalization', () => {
  it('keeps notification badge metadata and does not mutate the source', () => {
    const input = {
      status: 'success',
      data: [],
      elements: [],
      unread: 3,
      total: 10,
      limit: 2,
      offset: 4,
    };
    expect(normalizeResponse(input)).toEqual({
      success: true,
      data: [],
      meta: { unread: 3, total: 10, limit: 2, offset: 4 },
    });
    expect(input).toHaveProperty('unread', 3);
  });
  it('preserves success messages and mutation identifiers', () => {
    expect(
      normalizeResponse({
        status: 'success',
        success: true,
        id: '1',
        message: 'Đã xóa',
      }),
    ).toEqual({ success: true, data: { id: '1' }, message: 'Đã xóa' });
  });
  it('retains complete media metadata instead of taking only its legacy elements alias', () => {
    const media = {
      url: '/file',
      file_name: 'photo.png',
      elements: { url: '/file' },
    };
    expect(normalizeResponse(media)).toEqual({ success: true, data: media });
  });
  it('uses null for empty success results', () => {
    expect(normalizeResponse(undefined)).toEqual({ success: true, data: null });
    expect(normalizeResponse({ status: 'success', message: 'Đã lưu' })).toEqual(
      { success: true, data: null, message: 'Đã lưu' },
    );
  });
});
