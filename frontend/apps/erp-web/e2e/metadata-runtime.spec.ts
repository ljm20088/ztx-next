import { expect, test } from '@playwright/test'

test('Document Runtime 元数据驱动列表、创建和编辑采购订单', async ({ page }) => {
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link', required: true, target: 'Supplier' },
      { name: 'order_date', label: '采购日期', type: 'Date', required: true },
      { name: 'delivery_date', label: '要求交货日期', type: 'Date' },
      { name: 'currency', label: '币种', type: 'Link', required: true, target: 'Currency' },
      { name: 'status', label: '状态', type: 'Select', readOnly: true, options: ['Draft', 'Submitted'] },
      { name: 'total_amount', label: '订单总金额', type: 'Money', readOnly: true },
      { name: 'items', label: '采购明细', type: 'Table', target: 'Purchase Order Item' },
    ],
    children: [{
      doctype: 'Purchase Order Item',
      parentField: 'items',
      fields: [
        { name: 'item', label: '物料', type: 'Link', required: true, target: 'Item' },
        { name: 'quantity', label: '数量', type: 'Quantity', required: true },
        { name: 'unit', label: '单位', type: 'Link', target: 'Unit' },
        { name: 'unit_price', label: '单价', type: 'Money', required: true },
        { name: 'amount', label: '金额', type: 'Money', readOnly: true },
      ],
    }],
    views: {
      list: { fields: ['supplier', 'order_date', 'status', 'total_amount'] },
      form: { sections: [
        { label: '基本信息', fields: ['supplier', 'order_date', 'delivery_date', 'currency'] },
        { label: '采购明细', fields: ['items'] },
      ] },
    },
  }
  const documentId = '00000000-0000-0000-0000-000000000099'
  let saved: Record<string, unknown> | null = null
  let version = 1

  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))

  await page.route(url => url.pathname === '/api/v1/documents/purchase_order', async route => {
    const method = route.request().method()
    if (method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: saved ? [saved] : [],
          total: saved ? 1 : 0,
          page: 1,
          pageSize: 20,
        }),
      })
    }
    const payload = route.request().postDataJSON() as Record<string, unknown>
    saved = {
      ...payload,
      id: documentId,
      version,
      status: 'Draft',
      total_amount: 25,
      items: Array.isArray(payload.items) ? payload.items : [],
    }
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(saved) })
  })

  await page.route(url => url.pathname === '/api/v1/documents/purchase_order/' + documentId, async route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(saved),
      })
    }
    const payload = route.request().postDataJSON() as Record<string, unknown>
    expect(payload.version).toBe(version)
    version += 1
    saved = { ...saved, ...payload, version }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) })
  })

  await page.goto('/developer/lists/purchase_order')
  await expect(page.getByText('共 0 条')).toBeVisible()
  await page.getByRole('button', { name: '新建' }).click()
  await expect(page.getByRole('heading', { name: '基本信息' })).toBeVisible()

  await page.getByLabel('供应商').fill('SUP-001')
  await page.getByLabel('采购日期').fill('2026-12-01')
  await page.getByLabel('币种').fill('CNY')
  await page.getByRole('button', { name: '添加明细' }).click()
  const detailInputs = page.locator('tbody input')
  await detailInputs.nth(0).fill('ITEM-001')
  await detailInputs.nth(1).fill('2')
  await detailInputs.nth(2).fill('EA')
  await detailInputs.nth(3).fill('12.5')

  await page.locator('footer.sticky').getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('单据已保存')).toBeVisible()
  await expect(page).toHaveURL(new RegExp('/developer/documents/purchase_order/' + documentId))
  expect(saved?.supplier).toBe('SUP-001')
  expect(saved?.version).toBe(1)

  await page.getByLabel('采购日期').fill('2026-12-02')
  await page.locator('footer.sticky').getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('单据已保存')).toBeVisible()
  expect(saved?.version).toBe(2)
  expect(saved?.order_date).toBe('2026-12-02')
})
