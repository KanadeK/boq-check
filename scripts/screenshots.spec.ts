import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

const screenshotsDirectory = path.resolve(process.cwd(), 'docs/screenshots');
const socialPreviewPath = path.resolve(process.cwd(), 'docs/social-preview.png');

async function openHome(page: Page): Promise<void> {
  await page.goto('./');
  await expect(
    page.getByRole('heading', { name: '上传清单，三分钟完成交付前体检。' }),
  ).toBeVisible();
}

async function openMapping(page: Page): Promise<void> {
  await openHome(page);
  await page.getByRole('button', { name: '加载演示清单' }).click();
  await expect(page.getByRole('heading', { name: '确认工作表与字段映射' })).toBeVisible();
}

async function openResults(page: Page): Promise<void> {
  await openMapping(page);
  await page.getByRole('checkbox', { name: /我已确认此工作表的字段映射/u }).check();
  await page.getByRole('button', { name: '开始检查' }).click();
  await expect(page.getByText('当前显示 18 条，共检出 18 条。')).toBeVisible();
}

test('从真实演示流程生成文档截图和社交预览', async ({ page }) => {
  await mkdir(screenshotsDirectory, { recursive: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openHome(page);
  await page.screenshot({
    path: path.join(screenshotsDirectory, 'home.png'),
    animations: 'disabled',
  });

  await openMapping(page);
  await page.screenshot({
    path: path.join(screenshotsDirectory, 'mapping.png'),
    animations: 'disabled',
  });

  await openResults(page);
  await page.screenshot({
    path: path.join(screenshotsDirectory, 'results.png'),
    animations: 'disabled',
  });

  await page.setViewportSize({ width: 1280, height: 640 });
  await openHome(page);
  await page.screenshot({
    path: socialPreviewPath,
    animations: 'disabled',
  });
});
