import { expect, test } from '@playwright/test';

test('tự chỉ định module và cổng nhập rồi bắt đầu xuất khay', async ({ context, page }) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  await context.addCookies([
    { name: 'accessToken', value: 'fixture-only-not-a-real-token', url: 'http://127.0.0.1:3305' },
    { name: 'selectedWarehouseId', value: 'movement-test', url: 'http://127.0.0.1:3305' },
  ]);
  await page.goto('/jobs/import', { waitUntil: 'domcontentloaded' });
  async function chooseTray(label: string) {
    await page.getByRole('img', { name: 'Thêm', exact: true }).click();
    await page.getByRole('combobox', { name: label, exact: true }).click();
    await page.getByText(/^TRAY-E2E · /).click();
  }

  await chooseTray('Chọn khay');
  await expect(page.getByRole('combobox', { name: 'Chọn tháp' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Module và tầng đề xuất' })).toHaveValue(/^Module 1 · Tầng 1/);
  await expect(page.getByRole('textbox', { name: 'Cổng nhập đề xuất' })).toHaveValue('Cổng vào: IN-01');
  const confirmInbound = page.getByRole('button', { name: 'Xác nhận nhập', exact: true });
  await expect(confirmInbound).toBeDisabled();
  await page.getByRole('button', { name: 'Ghi nhận đặt khay tại cổng', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Cổng đang giữ khay' })).toHaveValue('Đang chờ tại cổng IN-01');
  await confirmInbound.click();
  const rows = page.getByRole('row').filter({ hasText: 'TRAY-E2E' });
  await expect(rows.filter({ hasText: 'Nhập khay' })).toContainText('A-01', { timeout: 90000 });

  await page.goto('/jobs/export', { waitUntil: 'domcontentloaded' });
  await page.getByRole('img', { name: 'Thêm', exact: true }).click();
  await page.getByRole('switch', { name: 'Chọn vị trí chỉ định' }).click();
  await expect(page.getByText('Chỉ định vị trí lấy hàng', { exact: true })).toBeVisible();
  await page.getByRole('switch', { name: 'Chọn vị trí chỉ định' }).click();
  await expect(page.getByText('Ưu tiên tự động phân bổ vị trí', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Quy cách thép', exact: true }).click();
  await page.getByText(/^THEP-01 · Thép kiểm thử/).click();
  await page.getByRole('spinbutton', { name: 'Số tấm cần xuất' }).fill('9');
  await expect(page.getByText('Còn 10 tấm trên kệ · có thể xuất ngay 0/9 tấm.')).toBeVisible();
  await expect(page.getByText('10 tấm trên khay phải chờ cổng xuất.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bắt đầu xuất', exact: true })).toBeDisabled();
  await page.getByRole('spinbutton', { name: 'Số tấm cần xuất' }).fill('8');
  await expect(page.getByText('Dư 2 tấm')).toBeVisible();
  await page.getByRole('button', { name: 'Xem chi tiết vật tư trong kho' }).click();
  await page.getByText('Gom khay lẻ (Giải phóng vị trí kho)', { exact: true }).click();
  await expect(page.getByText('TRAY-E2E')).toBeVisible();
  await page.getByRole('button', { name: /^Xác nhận chọn/ }).click();
  await expect(page.getByRole('region', { name: 'Danh sách khay đề xuất' })).toContainText('TRAY-E2E');
  await page.getByRole('button', { name: 'Bắt đầu xuất', exact: true }).click();
  await expect(rows.filter({ hasText: 'Xuất khay' })).toContainText('Đang thực hiện', { timeout: 90000 });
  await expect(rows).toHaveCount(1);
});
