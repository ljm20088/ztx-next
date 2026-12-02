import { expect, test } from '@playwright/test'

const api = 'http://127.0.0.1:8080'

test('真实 API：浏览器创建、保存、重新打开并查询采购订单', async ({ page, request }) => {
  const suffix = Date.now().toString()
  const supplierName = 'Live UI Supplier ' + suffix
  const itemName = 'Live UI Item ' + suffix
  const supplierResponse = await request.post(api + '/api/v1/documents/supplier', {
    data: { supplier_code: 'LUI-' + suffix, supplier_name: supplierName, status: 'Active' },
  })
  expect(supplierResponse.ok()).toBeTruthy()
  const supplier = await supplierResponse.json() as { id: string }
  const itemResponse = await request.post(api + '/api/v1/documents/item', {
    data: { item_code: 'LUI-' + suffix, item_name: itemName, item_type: 'Raw Material', description: 'Live browser test' },
  })
  expect(itemResponse.ok()).toBeTruthy()
  const item = await itemResponse.json() as { id: string }

  await page.goto('/developer/lists/purchase_order')
  await page.getByRole('button', { name: '新建' }).click()
  await expect(page.getByRole('heading', { name: '基本信息' })).toBeVisible()

  await page.getByLabel('供应商').fill(supplierName)
  await page.getByRole('option', { name: supplierName }).click()
  await page.getByLabel('采购日期').fill('2026-12-02')
  await page.getByLabel('币种').fill('USD')
  await page.getByRole('option', { name: 'USD' }).click()

  await page.getByRole('button', { name: '添加明细' }).click()
  const cells = page.locator('tbody input')
  await cells.nth(0).fill(itemName)
  await page.getByRole('option', { name: itemName }).click()
  await cells.nth(1).fill('2')
  await cells.nth(2).fill('EA')
  await page.getByRole('option', { name: 'EA' }).click()
  await cells.nth(3).fill('12.5')
  await expect(page.getByText('25.00').first()).toBeVisible()

  await page.locator('footer.sticky').getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page).toHaveURL(/\/developer\/documents\/purchase_order\/[0-9a-f-]+/)
  const orderUrl = page.url()
  const orderId = new URL(orderUrl).pathname.split('/').at(-1)!
  const saved = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(saved.supplier).toBe(supplier.id)
  expect(Number(saved.total_amount)).toBe(25)
  expect((saved.items as Record<string, unknown>[])[0]?.item).toBe(item.id)

  // Given 已保存的采购订单，When 浏览器重新打开，Then API 数据应恢复到表单。
  await page.reload()
  await expect(page.getByLabel('供应商')).toHaveValue(supplierName)
  await expect(page.getByLabel('采购日期')).toHaveValue('2026-12-02')

  // Given 列表含该采购订单，When 使用服务端搜索，Then 结果只包含目标供应商的单据。
  await page.goto('/developer/lists/purchase_order')
  await page.getByLabel('搜索列表字段').fill(supplierName)
  await page.getByLabel('搜索列表字段').press('Enter')
  await expect(page.getByText('共 1 条')).toBeVisible()
  await page.getByRole('row').filter({ hasText: supplierName }).dblclick()
  await expect(page.getByLabel('采购日期')).toHaveValue('2026-12-02')

  // Given 重新打开的草稿单据，When 修改并保存，Then 服务端应返回递增版本且持久化新值。
  await page.getByLabel('采购日期').fill('2026-12-03')
  await page.locator('footer.sticky').getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  const updated = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(updated.version).toBe(2)
  expect(updated.order_date).toBe('2026-12-03')
})
