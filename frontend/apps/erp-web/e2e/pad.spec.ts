import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'pad-user-1', username: 'pad.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
})

test('Pad 导航菜单可触控展开，三级菜单与操作目标保持在视口内', async ({ page }) => {
  // Given 用户使用 Pad 触控设备进入工作区。
  await page.goto('/workspace')
  await expect(page.getByTestId('workspace-home')).toBeVisible()
  await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)

  // When 点击一级菜单和二级分类。
  await page.getByRole('button', { name: '管理中心', exact: true }).click()
  await page.getByRole('button', { name: '低代码开发', exact: true }).click()
  const feature = page.getByRole('menuitem', { name: /DocType 管理/ })
  await expect(feature).toBeVisible()

  // Then 三级菜单在当前 Pad 视口内完整可见，触控目标至少 40px。
  const viewport = page.viewportSize()!
  const menuBounds = await feature.boundingBox()
  expect(menuBounds).not.toBeNull()
  expect(menuBounds!.x).toBeGreaterThanOrEqual(0)
  expect(menuBounds!.y).toBeGreaterThanOrEqual(0)
  expect(menuBounds!.x + menuBounds!.width).toBeLessThanOrEqual(viewport.width)
  expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(viewport.height)
  expect(menuBounds!.height).toBeGreaterThanOrEqual(40)

  // When 用户点击三级功能。
  await feature.click()

  // Then 页面成功打开，工作区标签和主内容均可见。
  await expect(page.getByRole('heading', { name: 'DocType 元数据设计器' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '工作区标签' }).getByText('DocType 管理')).toBeVisible()
  const content = await page.locator('.workspace-main').boundingBox()
  expect(content).not.toBeNull()
  expect(content!.width).toBeGreaterThan(320)
})

test('Pad 未保存保护 Dialog 在竖横屏均完整显示且按钮可触控', async ({ page }) => {
  // Given Runtime 表单 Metadata 与单据由测试 API 提供。
  const documentId = '7b9f5b9e-10c8-4f10-9e42-2c2f8a1c91d2'
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    label: 'Pad 验收单据',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Data' },
      { name: 'order_date', label: '采购日期', type: 'Date' },
    ],
    views: { form: { sections: [{ label: '基本信息', fields: ['supplier', 'order_date'] }] } },
  }
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route(`**/api/v1/documents/purchase_order/${documentId}`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: documentId, version: 1, status: 'Draft', supplier: 'SUP-001', order_date: '2026-12-01' }),
  }))
  await page.goto(`/developer/documents/purchase_order/${documentId}`)
  const supplier = page.locator('#doc-supplier')
  await expect(supplier).toHaveValue('SUP-001')
  await supplier.fill('SUP-EDITED')

  // When 尝试切换到工作台，触发统一未保存修改确认 Dialog。
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await tabs.getByRole('button', { name: /工作台/ }).click()
  const dialog = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await expect(dialog).toBeVisible()

  // Then Dialog 和两个操作按钮在 Pad 竖屏 / 横屏均位于视口内，按钮热区不小于 40px。
  for (const viewport of [{ width: 768, height: 1024 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize(viewport)
    const bounds = await dialog.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.y).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width)
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height)
    for (const label of ['继续编辑', '放弃修改']) {
      const button = dialog.getByRole('button', { name: label })
      const buttonBounds = await button.boundingBox()
      expect(buttonBounds).not.toBeNull()
      expect(buttonBounds!.height).toBeGreaterThanOrEqual(40)
      expect(buttonBounds!.x).toBeGreaterThanOrEqual(bounds!.x)
      expect(buttonBounds!.x + buttonBounds!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
    }
  }

  // When 用户选择继续编辑，Then Dialog 关闭且未保存内容仍保留。
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(dialog).toBeHidden()
  await expect(supplier).toHaveValue('SUP-EDITED')
})
