import { test, expect } from '@playwright/test'

// 工作区启动后展示标签、菜单和 Runtime 状态
test('工作区启动后应展示标签、菜单和 Runtime 状态', async ({ page }) => {
  // Given：采购订单元数据接口返回有效定义。
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata: { doctype: 'Purchase Order' } })
  }))

  // When：用户打开工作区。
  await page.goto('/')

  // Then：工作区展示标签、页面内容、模块导航和 Runtime 状态。
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toContainText('采购订单')
  await expect(page.getByRole('heading', { name: '采购订单端到端原型' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: '模块导航' })).toBeVisible()
  await expect(page.locator('.metadata-status')).toContainText('采购订单元数据已加载')
  await expect(page.getByLabel('二级菜单')).toBeHidden()

  // When：用户悬停采购管理模块。
  await page.getByRole('button', { name: '采购管理' }).hover()

  // Then：二级菜单和对应的三级菜单展示。
  await expect(page.getByLabel('二级菜单')).toBeVisible()
  await expect(page.getByLabel('三级菜单')).toBeVisible()
  await expect(page.getByLabel('三级菜单').getByRole('button', { name: '采购订单' })).toBeVisible()

  // When：用户移出菜单区域。
  await page.mouse.move(1000, 500)

  // Then：悬停菜单收起，Runtime 状态仍保持已加载。
  await expect(page.getByLabel('二级菜单')).toBeHidden()
  await expect(page.locator('.metadata-status')).toContainText('采购订单元数据已加载')
  await page.screenshot({ path: 'test-results/workspace.png', fullPage: true })
})
