import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const baselineEnabled = process.env.ZTX_UPDATE_VISUAL_BASELINES === '1'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      id: 'tenant-user-1',
      username: 'tenant.admin',
      tenantId: 'tenant-1',
      tenantCode: 'demo',
      role: 'TENANT_ADMIN',
    }),
  }))
})

async function captureBaseline(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, snapshotName: string) {
  // Given 桌面 E2E 已采用 1440 × 900 笔记本视口，When 执行既有视觉基准，Then 固定回原截图视口，避免无关的基准图变化。
  if (testInfo.project.name === 'chromium') await page.setViewportSize({ width: 1280, height: 720 })
  const baselinePath = testInfo.snapshotPath(snapshotName)
  test.skip(!baselineEnabled && !existsSync(baselinePath), '尚无经用户确认的视觉基准；设置 ZTX_UPDATE_VISUAL_BASELINES=1 后可生成')
  await expect(page).toHaveScreenshot(snapshotName, {
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
    maxDiffPixelRatio: 0.01,
  })
}

test('工作台视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  await page.goto('/workspace')
  await expect(page.getByTestId('workspace-home')).toBeVisible()
  await captureBaseline(page, testInfo, 'workspace.png')
})

test('报表视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  await page.goto('/reports/overview')
  await expect(page.getByTestId('report-view')).toBeVisible()
  await captureBaseline(page, testInfo, 'report-overview.png')
})

test('企业登录视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  await page.goto('/tenant/login')
  await expect(page.getByRole('heading', { name: '企业登录' })).toBeVisible()
  await captureBaseline(page, testInfo, 'tenant-login.png')
})

test('DocType 元数据设计器视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  const definitions = [
    { name: 'purchase_order', label: '采购订单', doctype: 'Purchase Order', fields: [{ name: 'supplier', label: '供应商', type: 'Link' }, { name: 'order_date', label: '采购日期', type: 'Date' }] },
    { name: 'supplier', label: '供应商', doctype: 'Supplier', fields: [{ name: 'supplier_name', label: '供应商名称', type: 'Text' }] },
    { name: 'item', label: '物料', doctype: 'Item', fields: [{ name: 'item_name', label: '物料名称', type: 'Text' }] },
    { name: 'work_order', label: '生产工单', doctype: 'Work Order', fields: [{ name: 'subject', label: '工单主题', type: 'Text' }] },
  ]
  for (const definition of definitions) {
    const metadata = {
      doctype: definition.doctype,
      name: definition.name,
      label: definition.label,
      version: 1,
      fields: definition.fields,
      views: definition.name === 'purchase_order'
        ? { list: { fields: ['supplier', 'order_date'] }, form: { sections: [{ fields: ['supplier', 'order_date'] }] } }
        : { list: { fields: definition.fields.map(field => field.name) } },
    }
    await page.route(`**/api/v1/metadata/${definition.name}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ valid: true, metadata, version: 1 }),
    }))
  }
  await page.route(url => url.pathname === '/api/v1/documents/purchase_order' && url.searchParams.get('page') === '1' && url.searchParams.get('pageSize') === '20', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }),
  }))
  await page.goto('/developer/doctypes')
  await expect(page.getByRole('heading', { name: 'DocType 元数据设计器' })).toBeVisible()
  await captureBaseline(page, testInfo, 'metadata-designer.png')
})

test('平台租户管理视觉基准：桌面 / Pad 横竖屏', async ({ page }, testInfo) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'TENANT_AUTH_REQUIRED', message: '未登录' } }),
  }))
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'platform.admin', mfaEnabled: false }),
  }))
  // Given 平台租户列表通过状态字典渲染状态字段，When 加载视觉基准，Then 同时 mock 平台字典查询，避免请求真实后端。
  const dictionaryId = '30000000-0000-0000-0000-000000000001'
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Option Dictionary'), route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname)
    if (pathname.endsWith('/' + dictionaryId)) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: dictionaryId,
          dictionary_code: 'platform_tenant_status',
          dictionary_name: '平台租户状态',
          items: [
            { id: '40000000-0000-0000-0000-000000000001', value: 'PENDING', label: '待开通', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000002', value: 'PROVISIONING', label: '开通中', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000003', value: 'ACTIVE', label: '已启用', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000004', value: 'INACTIVE', label: '已停用', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000005', value: 'FAILED', label: '开通失败', status: 'Active' },
          ],
        }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{ id: dictionaryId, dictionary_code: 'platform_tenant_status' }],
        total: 1,
        page: 1,
        pageSize: 100,
      }),
    })
  })
  await page.route(url => decodeURIComponent(url.pathname) === '/api/v1/platform/documents/Platform Tenant', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }),
  }))
  await page.goto('/platform/tenants')
  await expect(page.getByRole('button', { name: '新建' })).toBeVisible()
  await expect(page.getByText('暂无数据')).toBeVisible()
  await captureBaseline(page, testInfo, 'tenant-management.png')
})
