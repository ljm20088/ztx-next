import { expect, test } from '@playwright/test'

const definitions = [
  {
    name: 'purchase_order',
    label: '采购订单',
    doctype: 'Purchase Order',
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link' },
      { name: 'order_date', label: '采购日期', type: 'Date' },
    ],
  },
  { name: 'supplier', label: '供应商', doctype: 'Supplier', fields: [{ name: 'supplier_name', label: '供应商名称', type: 'Text' }] },
  { name: 'item', label: '物料', doctype: 'Item', fields: [{ name: 'item_name', label: '物料名称', type: 'Text' }] },
  { name: 'work_order', label: '生产工单', doctype: 'Work Order', fields: [{ name: 'subject', label: '工单主题', type: 'Text' }] },
  { name: 'maintenance_request', label: '维修申请', doctype: 'Maintenance Request', fields: [{ name: 'subject', label: '主题', type: 'Text' }] },
]

test('DocType 设计器只展示 API 可读取的定义并保持只读', async ({ page }, testInfo) => {
  // Given 当前原型只支持读取 JSON Metadata，创建、修改和发布 API 尚未实现。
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

  // When 用户打开 DocType 设计器
  await page.goto('/developer/doctypes')

  // Then 页面明确只读，并展示 API 返回的版本与字段数量。
  await expect(page.getByRole('heading', { name: 'DocType 元数据设计器' })).toBeVisible()
  await expect(page.getByText(/元数据创建、修改、发布 API 尚未实现/)).toBeVisible()
  for (const definition of definitions) {
    await expect(page.getByRole('button', { name: definition.label })).toBeVisible()
  }
  await expect(page.getByText('v1 · 2 个字段')).toBeVisible()
  // Then 保存桌面 / Pad 真实设计器页面截图，供跨视口人工审查。
  if (testInfo.project.name === 'chromium' || testInfo.project.name.includes('pad')) {
    await page.screenshot({ path: `artifacts/frontend-visual-captures/metadata-designer-${testInfo.project.name}.png`, fullPage: true })
  }
  await expect(page.getByRole('button', { name: '保存草稿' })).toHaveCount(0)

  // When 用户选择已接入的采购订单
  await page.getByRole('button', { name: '采购订单' }).click()

  // Then 进入由 JSON Metadata 驱动的动态列表，而不是伪造一个可保存的设计器。
  await expect(page).toHaveURL('/developer/lists/purchase_order')
  await expect(page.getByTestId('list-pagination')).toContainText('0 条记录')
})

test('DocType 设计器忽略不可读取的定义并明确提示部分结果', async ({ page }) => {
  // Given 只有采购订单 Metadata 能读取，其余候选定义暂时不可用。
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      valid: true,
      version: 1,
      metadata: { name: 'purchase_order', label: '采购订单', doctype: 'Purchase Order', version: 1, fields: [{ name: 'supplier' }] },
    }),
  }))
  for (const definition of definitions.filter(item => item.name !== 'purchase_order')) {
    await page.route(`**/api/v1/metadata/${definition.name}`, route => route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'METADATA_NOT_FOUND', message: 'Metadata not found' } }),
    }))
  }

  // When 用户打开设计器。
  await page.goto('/developer/doctypes')

  // Then 只展示 API 成功返回的采购订单，不用候选清单填充空白。
  await expect(page.getByRole('button', { name: '采购订单' })).toBeVisible()
  await expect(page.getByRole('button', { name: '供应商' })).toHaveCount(0)
  await expect(page.getByText(/部分元数据暂时无法读取/)).toBeVisible()
})

test('DocType 设计器没有可读取定义时显示空状态', async ({ page }) => {
  // Given 所有已知候选定义均由 API 明确标记为不可用。
  for (const definition of definitions) {
    await page.route(`**/api/v1/metadata/${definition.name}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ valid: false, metadata: null, version: null }),
    }))
  }

  // When 用户打开设计器。
  await page.goto('/developer/doctypes')

  // Then 显示真实空状态，不显示静态候选按钮。
  await expect(page.getByText('当前没有可读取的 DocType')).toBeVisible()
  await expect(page.getByRole('button', { name: '采购订单' })).toHaveCount(0)
})
