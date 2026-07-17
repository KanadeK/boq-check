import { stat } from 'node:fs/promises';

import { expect, test, type Page, type Request } from '@playwright/test';

const runtimeErrors = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
});

test.afterEach(({ page }) => {
  expect(runtimeErrors.get(page) ?? [], '页面控制台和运行时不应出现错误').toEqual([]);
});

async function openDemoResults(page: Page): Promise<void> {
  await page.goto(process.env.BOQ_CHECK_E2E_URL ?? './');
  await page.getByRole('button', { name: '加载演示清单' }).click();

  await expect(page.getByRole('heading', { name: '确认工作表与字段映射' })).toBeVisible();
  await expect(page.getByLabel('综合楼清单 表头行')).toHaveValue('4');
  await page.getByRole('checkbox', { name: /我已确认此工作表的字段映射/ }).check();

  const startButton = page.getByRole('button', { name: '开始检查' });
  await expect(startButton).toBeEnabled();
  await startButton.click();

  await expect(page.getByText('检查完成')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'boq-check-demo.xlsx' })).toBeVisible();
  await expect(page.getByText('当前显示 18 条，共检出 18 条。')).toBeVisible();
  await expect(page.getByRole('button', { name: /^错误\s*5$/u })).toBeVisible();
  await expect(page.getByRole('button', { name: /^警告\s*8$/u })).toBeVisible();
  await expect(page.getByRole('button', { name: /^提示\s*5$/u })).toBeVisible();
}

function requestSummary(request: Request) {
  return {
    method: request.method(),
    resourceType: request.resourceType(),
    url: request.url(),
    hasBody: request.postData() !== null,
    postData: request.postData() ?? '',
  };
}

test('拒绝非 XLSX 上传并显示可恢复错误', async ({ page }) => {
  await page.goto(process.env.BOQ_CHECK_E2E_URL ?? './');

  await page.locator('input[type="file"]').setInputFiles({
    name: '错误格式.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an xlsx workbook'),
  });

  await expect(page.getByRole('alert')).toHaveText('仅支持 .xlsx 文件，请检查文件扩展名。');
  await expect(
    page.getByRole('heading', { name: '上传清单，三分钟完成交付前体检。' }),
  ).toBeVisible();
});

test('完整演示流程在本地完成且分析期间不上传业务数据', async ({ page }) => {
  const requests: ReturnType<typeof requestSummary>[] = [];
  const webSockets: string[] = [];
  page.on('request', (request) => requests.push(requestSummary(request)));
  page.on('websocket', (socket) => webSockets.push(socket.url()));

  await openDemoResults(page);

  const dataRequests = requests.filter(({ resourceType }) =>
    ['fetch', 'xhr'].includes(resourceType),
  );
  expect(dataRequests).toEqual([
    expect.objectContaining({
      method: 'GET',
      hasBody: false,
      url: expect.stringContaining('/demo/boq-check-demo.xlsx'),
    }),
  ]);
  expect(requests.filter(({ method, hasBody }) => method !== 'GET' || hasBody)).toEqual([]);
  const appOrigin = new URL(page.url()).origin;
  const businessSentinels = ['010103001001', '示例工程——综合楼清单质量检查演示'];
  for (const request of requests) {
    expect(new URL(request.url).origin).toBe(appOrigin);
    const decodedUrl = safeDecodeURIComponent(request.url);
    for (const sentinel of businessSentinels) {
      expect(decodedUrl).not.toContain(sentinel);
      expect(request.postData).not.toContain(sentinel);
    }
  }
  expect(webSockets).toEqual([]);

  await page.reload();
  await expect(
    page.getByRole('heading', { name: '上传清单，三分钟完成交付前体检。' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'boq-check-demo.xlsx' })).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
});

test('结果页支持错误筛选、编码搜索、详情、XLSX 下载和规则重检', async ({ page }, testInfo) => {
  await openDemoResults(page);

  await page.getByRole('button', { name: /^错误\s*5$/u }).click();
  await expect(page.getByText('当前显示 5 条，共检出 18 条。')).toBeVisible();
  await page.getByRole('button', { name: '清除筛选' }).first().click();

  const search = page.getByPlaceholder('搜索编码、名称或问题内容');
  await search.fill('010103001001');
  await expect(page.getByText('当前显示 1 条，共检出 18 条。')).toBeVisible();

  if (testInfo.project.name === 'mobile-chromium') {
    await page
      .locator('.md\\:hidden')
      .getByRole('button')
      .filter({ hasText: '示例砌块墙' })
      .click();
  } else {
    await page
      .locator('tbody tr')
      .filter({ hasText: '010103001001' })
      .getByRole('button', { name: '8' })
      .click();
  }

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Excel 第 8 行');
  await expect(dialog).toContainText('示例砌块墙');
  await dialog.getByRole('button', { name: '关闭问题详情' }).click();

  await search.fill('');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 XLSX' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^boq-check-report-\d{8}-\d{4}\.xlsx$/u);
  const downloadPath = await download.path();
  expect((await stat(downloadPath)).size).toBeGreaterThan(1000);

  await page.getByText('规则与容差设置').click();
  const missingCodeRule = page.getByRole('checkbox', {
    name: /BQ003 项目编码缺失/,
  });
  await expect(missingCodeRule).toBeChecked();
  await missingCodeRule.uncheck();
  await page.getByRole('button', { name: '应用并重新检查' }).click();

  await expect(page.getByText('当前显示 17 条，共检出 17 条。')).toBeVisible();
  await page.getByLabel('检查规则').selectOption('BQ003');
  await expect(page.getByText('当前显示 0 条，共检出 17 条。')).toBeVisible();
  await expect(page.getByText('没有符合当前筛选的问题')).toBeVisible();
});

test('移动布局使用问题卡片且页面无横向溢出', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chromium', '仅验证移动项目');
  await openDemoResults(page);

  await expect(page.locator('.hidden.md\\:block')).toBeHidden();
  const firstCard = page.locator('.md\\:hidden').getByRole('button').first();
  await expect(firstCard).toBeVisible();

  const viewport = page.viewportSize();
  const layout = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);

  await firstCard.click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  if (viewport !== null) {
    expect((await drawer.boundingBox())?.width).toBeLessThanOrEqual(viewport.width);
  }
});

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
