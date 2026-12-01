import { expect, test } from '@playwright/test'

test('DocType 设计器在原型阶段只读展示已接入定义', async ({ page }) => {
  // Given 当前原型只支持从 JSON Metadata 加载定义，尚不支持创建或发布 Metadata
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link' },
      { name: 'order_date', label: '采购日期', type: 'Date' },
    ],
    views: { list: { fields: ['supplier', 'order_date'] }, form: { sections: [{ fields: ['supplier', 'order_date'] }] } },
  }
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route(url => url.pathname === '/api/v1/documents/purchase_order' && url.searchParams.get('page') === '1' && url.searchParams.get('pageSize') === '20', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }),
  }))

  // When 用户打开 DocType 设计器
  await page.goto('/developer/doctypes')

  // Then 明确说明当前为只读入口，不展示未实现的保存/发布操作
  await expect(page.getByRole('heading', { name: 'DocType 元数据设计器' })).toBeVisible()
  await expect(page.getByText(/元数据创建、修改、发布 API 尚未实现/)).toBeVisible()
  await expect(page.getByRole('button', { name: '采购订单' })).toBeVisible()
  await expect(page.getByRole('button', { name: '供应商' })).toBeVisible()
  await expect(page.getByRole('button', { name: '物料' })).toBeVisible()
  await expect(page.getByRole('button', { name: '生产工单' })).toBeVisible()
  await expect(page.getByRole('button', { name: '维修申请' })).toBeVisible()
  await expect(page.getByRole('button', { name: '保存草稿' })).toHaveCount(0)

  // When 用户选择已接入的采购订单
  await page.getByRole('button', { name: '采购订单' }).click()

  // Then 进入由 JSON Metadata 驱动的动态列表，而不是伪造一个可保存的设计器
  await expect(page).toHaveURL('/developer/lists/purchase_order')
  await expect(page.getByText('共 0 条')).toBeVisible()
})
