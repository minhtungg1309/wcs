import { test, expect } from '@playwright/test';

test('opens real viewer, maps sparse slots, selects a location and repeatedly switches 2D/3D', async ({ page, context }) => {
  test.setTimeout(120000);
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  await context.addCookies([{ name: 'accessToken', value: 'fixture-only-not-a-real-token', url: 'http://127.0.0.1:3305' }]);
  await page.goto('/warehouse/scene-test/view');
  await page.getByText('3D', { exact: true }).click();
  await page.getByRole('button', { name: 'Xem thông tin', exact: true }).click();
  await expect(page.getByTestId('scene-capacity')).toContainText('8 vị trí', { timeout: 60000 });
  await expect(page.getByTestId('scene-node-count')).toContainText('18 node · 8 khu vực');
  await expect(page.getByTestId('tower-scene-canvas').locator('canvas')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('tower-map-3d').getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Chọn vị trí 3D').selectOption('loc-n-0-0-5');
  await expect(page.getByRole('region', { name: 'Chi tiết vị trí 3D' })).toContainText('Mức 5');
  await page.getByRole('button', { name: 'Mặt bên', exact: true }).click();
  await page.getByRole('button', { name: 'Nhìn trên', exact: true }).click();
  await page.getByRole('button', { name: 'Bật xoay tự động', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dừng xoay tự động', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Dừng xoay tự động', exact: true }).click();
  await page.getByRole('button', { name: 'Xem thông tin', exact: true }).click();
  await page.getByLabel('Tower hiển thị 3D').selectOption('t1');
  await expect(page.getByTestId('scene-capacity')).toContainText('4 vị trí');
  await page.getByLabel('Chọn vị trí 3D').selectOption('loc-n-1-1-3');
  await page.getByRole('button', { name: 'Phối cảnh', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Chi tiết vị trí 3D' })).toContainText('Mức 3');
  await page.getByRole('button', { name: 'Xem thông tin', exact: true }).click();
  await expect(page.getByTestId('scene-capacity')).toContainText('4 vị trí');
  await expect(page.getByTestId('scene-node-count')).toContainText('9 node · 4 khu vực');
  await page.getByLabel('Chọn vị trí 3D').selectOption('node:out-t1');
  await expect(page.getByRole('region', { name: 'Chi tiết vị trí 3D' })).toContainText('Điểm xuất bên phải');
  await expect(page.getByRole('region', { name: 'Chi tiết vị trí 3D' })).toContainText('Khu xuất hàng');
  await expect(page.getByRole('region', { name: 'Chi tiết vị trí 3D' })).toContainText('Có khay/hàng');
  await expect(page.getByRole('dialog', { name: 'Thông tin hệ thống tower' })).toBeHidden();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: 'test-results/tower-map-3d.png' });
  await page.getByRole('button', { name: 'Toàn màn hình', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/app-fullscreen-mode/);
  await page.getByRole('button', { name: 'Thoát toàn màn hình', exact: true }).click();
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: 'Bản đồ 2D', exact: true }).click();
    await expect(page.getByTestId('tower-map-3d')).toHaveCount(0);
    await page.getByText('3D', { exact: true }).click();
    await expect(page.getByTestId('tower-scene-canvas').locator('canvas')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Chi tiết vị trí 3D' })).toContainText('OUT-t1');
  }
  expect(failures).toEqual([]);
});
