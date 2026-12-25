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

test('Pad 关闭未保存标签的保护 Dialog 在竖横屏均完整显示且按钮可触控', async ({ page }) => {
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
      { name: 'status', label: '状态', type: 'Select', options: ['Draft', 'Open', 'Closed', 'Cancelled'] },
    ],
    views: {
      form: {
        sections: [{ label: '基本信息', fields: ['supplier', 'order_date', 'status'] }],
        statusField: 'status',
        editableValues: ['Draft'],
      },
    },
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
  await expect(supplier).toHaveText('SUP-001')
  await expect(supplier).toHaveAttribute('aria-readonly', 'true')
  await expect(supplier).not.toBeDisabled()

  // When 用户点击通用编辑按钮。
  await page.getByTestId('document-edit').click()

  // Then Draft 单据进入编辑模式，供应商字段恢复可编辑。
  await expect(supplier).toBeEnabled()
  await supplier.fill('SUP-EDITED')

  // When 用户切换到工作台，Then 不将切换误判为放弃修改，标签不显示未保存标记。
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  const documentTab = tabs.locator('button.workspace-tab').filter({ hasText: 'Pad 验收单据' })
  const closeDocumentTab = tabs.getByLabel(/关闭 Pad 验收单据/)
  await tabs.getByRole('button', { name: /工作台/ }).click()
  await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toHaveCount(0)
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)

  // When 用户关闭有未保存修改的单据标签，Then 才显示保护 Dialog。
  await closeDocumentTab.click()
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

  // When 用户选择继续编辑并重新激活单据，Then Dialog 关闭且未保存内容仍完整保留。
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(dialog).toBeHidden()
  await documentTab.click()
  await expect(supplier).toHaveValue('SUP-EDITED')
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)
})


test('Pad 工作台 KPI、趋势、待办与最近记录按可用宽度清晰呈现', async ({ page }, testInfo) => {
  // Given 用户明确选择展开导航，测试较窄内容区下工作台记录表的横向滚动。
  await page.addInitScript(() => window.localStorage.setItem('ztx-nav-collapsed', 'false'))
  await page.goto('/workspace')
  const kpis = page.getByTestId('workspace-kpi')
  await expect(kpis).toHaveCount(4)
  await expect(page.getByTestId('business-trend')).toBeVisible()
  await expect(page.getByTestId('business-trend-unit')).toContainText('金额单位：万元')
  await expect(page.getByTestId('pending-items')).toBeVisible()
  await expect(page.getByTestId('recent-business')).toBeVisible()
  await expect(page.getByText('让协同更高效')).toHaveCount(0)

  // Then 四张 KPI 在 Pad 横竖屏均按两列排列，趋势图由主图承载，不重复堆叠装饰性迷你折线。
  const boxes = await kpis.evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect()
    return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
  }))
  expect(boxes[0].y).toBeCloseTo(boxes[1].y, 0)
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x)
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y)
  for (const box of boxes) {
    expect(box.width).toBeGreaterThan(180)
    expect(box.height).toBeGreaterThanOrEqual(90)
  }
  await expect(page.getByTestId('workspace-kpi-value')).toHaveCount(4)
  await expect(page.getByTestId('workspace-kpi-trend')).toHaveCount(4)
  await expect(page.getByTestId('workspace-kpi-unit')).toHaveCount(3)

  // And 待办、快捷入口和最近访问在触屏上保持足够大的操作热区。
  const touchTargets = await Promise.all([
    ...await page.getByTestId('pending-items').locator('button').all(),
    ...await page.getByTestId('quick-panel').locator('button').all(),
    ...await page.locator('section').filter({ has: page.getByRole('heading', { name: '最近访问' }) }).locator('button').all(),
  ].map(async element => element.boundingBox()))
  expect(touchTargets.every(Boolean)).toBe(true)
  for (const bounds of touchTargets) expect(bounds!.height).toBeGreaterThanOrEqual(48)

  // And Pad 竖屏的最近业务表格保留横向滚动与键盘访问，横屏则优先完整展示字段。
  const records = page.getByRole('region', { name: '最近业务记录表格，可横向滚动查看全部字段' })
  await expect(records).toBeVisible()
  await expect(records).toHaveAttribute('tabindex', '0')
  if (page.viewportSize()!.width < 900) {
    await expect.poll(() => records.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
    await records.focus()
    await expect(records).toBeFocused()
    await records.evaluate(element => { element.scrollLeft = element.scrollWidth })
    await expect.poll(() => records.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await expect(records.locator('tbody tr').first().locator('td').last()).toBeVisible()
  }

  // Given 验收过程中可能聚焦并横向滚动了最近业务记录区域。
  // When 保存视觉基准截图前恢复页面初始阅读位置并移除测试焦点。
  await records.evaluate(element => { element.scrollLeft = 0; element.blur() })
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)

  // Then 截图应从页面首屏开始，不把测试用的焦点环或横向滚动位置误当作设计状态。
  await page.screenshot({ path: `artifacts/frontend-visual-captures/workspace-${testInfo.project.name}-expanded-navigation-table-scroll.png`, fullPage: true })
})
