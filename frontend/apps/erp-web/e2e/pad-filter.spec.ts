import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }, testInfo) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'pad-user-1', username: 'pad.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    label: '采购订单',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link', target: 'Supplier' },
      { name: 'status', label: '状态', type: 'Select', options: ['Draft', 'Submitted'] },
    ],
    views: { list: { fields: ['supplier', 'status'], filters: ['supplier', 'status'] } },
  }
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/documents/purchase_order*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [{ id: 'po-1', supplier: 'supplier-1', supplier_display: '供应商甲', status: 'Draft' }], total: 1, page: 1, pageSize: 20 }),
  }))
})

test('Pad 筛选 Popover 在当前方向完整显示、可触控并可通过 Escape 关闭', async ({ page }) => {
  // Given 用户在 Pad 竖屏或横屏打开采购订单列表。
  await page.goto('/developer/lists/purchase_order')
  await expect(page.locator('td[data-column-id="supplier"]')).toContainText('供应商甲')
  await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)

  // When 用户点击列表工具栏的筛选入口。
  const trigger = page.getByRole('button', { name: '筛选', exact: true })
  const triggerBounds = await trigger.boundingBox()
  expect(triggerBounds).not.toBeNull()
  expect(triggerBounds!.height).toBeGreaterThanOrEqual(40)
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')

  // Then 筛选面板高于固定表头，且完整处于当前 Pad 视口内。
  const panel = page.locator('[role="dialog"]').filter({ has: page.getByTestId('filter-group-actions') })
  await expect(panel).toBeVisible()
  const bounds = await panel.boundingBox()
  const viewport = page.viewportSize()!
  const zIndex = await panel.evaluate(element => Number(getComputedStyle(element).zIndex))
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height)
  expect(zIndex).toBeGreaterThan(10)
  // Then 保存筛选浮层的 Pad 实际布局截图，供人工检查遮挡和视口边界。
  await page.screenshot({ path: `artifacts/frontend-visual-captures/filter-${testInfo.project.name}.png`, fullPage: true })

  // When 用户按 Escape。
  await page.keyboard.press('Escape')

  // Then 面板关闭，焦点回到筛选入口。
  await expect(panel).toBeHidden()
  await expect(trigger).toBeFocused()
})
