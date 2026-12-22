import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptApiResponse, apiErrorMessage } from './api-response.ts';

test('login actions keep reading elements.token', () => {
  const response = adaptApiResponse({ success: true, data: { token: 'token', account: { id: '1' } } }, 'authorization');
  assert.equal(response.elements.token, 'token');
});
test('lists keep pagination and existing elements access', () => {
  const response = adaptApiResponse({ success: true, data: [{ id: '1' }], meta: { total: 8, page: 2 } }, '/accounts');
  assert.equal(response.total, 8);
  assert.equal(response.page, 2);
  assert.deepEqual(response.elements, [{ id: '1' }]);
});
test('menu tree remains a raw array and profile fields stay accessible', () => {
  assert.deepEqual(adaptApiResponse({ success: true, data: [] }, '/menu/tree?all=true'), []);
  assert.deepEqual(adaptApiResponse({ success: true, data: { user: { id: '1' }, permissions: [] } }, 'authorization/me').user, { id: '1' });
});
test('media URLs and entity status are preserved', () => {
  assert.equal(adaptApiResponse({ success: true, data: { url: '/file', elements: { url: '/file' } } }, 'media/upload').elements.url, '/file');
  assert.equal(adaptApiResponse({ success: true, data: { status: 2 } }, 'warehouse/1').status, 2);
});
test('validation errors expose actionable details, other failures expose their message', () => {
  assert.equal(apiErrorMessage({ success: false, error: { message: 'Invalid', details: ['name is required'] } }), 'name is required');
  assert.equal(apiErrorMessage({ success: false, error: { message: 'Không tìm thấy' } }), 'Không tìm thấy');
});
test('old upstream responses are passed through', () => {
  const old = { status: 'success', elements: [] };
  assert.equal(adaptApiResponse(old, 'accounts'), old);
});
