import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'pad-user-1', username: 'pad.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
  await page.route(url => decodeURIComponent(url.pathname) === '/api/v1/documents/Option Dictionary', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [{ id: 'dictionary-1', dictionary_code: 'purchase_order_status' }], total: 1, page: 1, pageSize: 100 }),
  }))
  await page.route(url => decodeURIComponent(url.pathname) === '/api/v1/documents/Option Dictionary/dictionary-1', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'dictionary-1', items: [
      { value: 'Draft', label: '未审核', status: 'Active' },
      { value: 'Open', label: '打开', status: 'Active' },
      { value: 'Closed', label: '关闭', status: 'Active' },
      { value: 'Cancelled', label: '取消', status: 'Active' },
    ] }),
  }))
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    label: '采购订单',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link', target: 'Supplier' },
      { name: 'order_date', label: '采购日期', type: 'Date' },
      { name: 'status', label: '状态', type: 'Select', dictionary: 'purchase_order_status' },
    ],
    views: {
      list: {
        fields: ['supplier', 'order_date', 'status'],
        filters: ['supplier', 'order_date', 'status'],
        quickFilters: ['supplier', 'order_date', 'status'],
      },
      form: { statusField: 'status' },
    },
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

test('Pad 筛选 Popover 在当前方向完整显示、可触控并可通过 Escape 关闭', async ({ page }, testInfo) => {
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

test('Pad 快速搜索按字段类型分配宽度，并以中文显示状态但保留原始查询值', async ({ page }, testInfo) => {
  // Given 采购订单列表配置了供应商、日期和状态三个快速筛选字段。
  await page.goto('/developer/lists/purchase_order')
  const quickSearch = page.getByTestId('list-quick-search')
  await expect(quickSearch.locator('[data-quick-filter-field="supplier"]')).toBeVisible()
  await expect(quickSearch.locator('[data-quick-filter-field="order_date"]')).toBeVisible()
  await expect(quickSearch.locator('[data-quick-filter-field="status"]')).toBeVisible()

  // Then 关联选择字段优先获得最大空间，日期次之，状态枚举保持紧凑。
  const [supplierBounds, dateBounds, statusBounds] = await Promise.all([
    quickSearch.locator('[data-quick-filter-field="supplier"]').boundingBox(),
    quickSearch.locator('[data-quick-filter-field="order_date"]').boundingBox(),
    quickSearch.locator('[data-quick-filter-field="status"]').boundingBox(),
  ])
  expect(supplierBounds).not.toBeNull()
  expect(dateBounds).not.toBeNull()
  expect(statusBounds).not.toBeNull()
  expect(supplierBounds!.width).toBeGreaterThan(dateBounds!.width)
  expect(dateBounds!.width).toBeGreaterThan(statusBounds!.width)

  // Then 三个快速筛选控件均完整落在快速筛选容器内，容器本身不出现横向溢出。
  const quickSearchBounds = await quickSearch.boundingBox()
  const quickSearchDimensions = await quickSearch.evaluate(element => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }))
  expect(quickSearchBounds).not.toBeNull()
  expect(quickSearchDimensions.scrollWidth).toBeLessThanOrEqual(quickSearchDimensions.clientWidth + 1)
  for (const [name, bounds] of [
    ['供应商 Link', supplierBounds],
    ['采购日期 Date', dateBounds],
    ['状态 Select', statusBounds],
  ] as const) {
    expect(bounds, name + ' 应有可见边界').not.toBeNull()
    expect(bounds!.x, name + ' 左侧不超出快速筛选容器').toBeGreaterThanOrEqual(quickSearchBounds!.x - 1)
    expect(bounds!.x + bounds!.width, name + ' 右侧不超出快速筛选容器').toBeLessThanOrEqual(quickSearchBounds!.x + quickSearchBounds!.width + 1)
    expect(bounds!.x + bounds!.width, name + ' 右侧不超出 Pad 视口').toBeLessThanOrEqual(page.viewportSize()!.width)
  }

  // When 用户打开状态快速筛选，Then 枚举选项使用 Metadata 中的中文状态标签。
  const statusControl = page.getByRole('combobox', { name: '状态', exact: true })
  const statusResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && filters.includes('"value":"Draft"')
  })
  await statusControl.click()
  await expect(page.getByRole('option', { name: '未审核', exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Draft', exact: true })).toHaveCount(0)
  await page.getByRole('option', { name: '未审核', exact: true }).click()

  // Then UI 显示中文标签，但发送给服务端的稳定业务值仍为 Draft；等待列表请求完成后再操作工具栏。
  const response = await statusResponse
  expect(new URL(response.url()).searchParams.get('filters')).toContain('"value":"Draft"')
  await expect(page.locator('td[data-column-id="status"]')).toContainText('未审核')

  // Given 高级筛选也使用同一状态 Metadata，When 用户为状态添加条件，Then 其枚举选项同样显示中文。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const filterDialog = page.locator('[role="dialog"]').filter({ has: page.getByTestId('filter-group-actions') })
  await expect(filterDialog).toBeVisible()
  await filterDialog.getByRole('button', { name: '+ 添加条件', exact: true }).click()
  const fieldSelector = filterDialog.getByRole('combobox', { name: '筛选字段', exact: true }).last()
  await fieldSelector.click()
  await page.getByRole('option', { name: '状态', exact: true }).click()
  const valueSelector = filterDialog.getByRole('combobox', { name: '筛选值', exact: true }).last()
  await valueSelector.click()
  await expect(page.getByRole('option', { name: '未审核', exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Draft', exact: true })).toHaveCount(0)

  // Given 高级筛选中的状态下拉仍展开，When 连续按 Escape，Then 先关闭选项列表，再关闭模态筛选面板。
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option', { name: '未审核', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(filterDialog).toBeHidden()
  await page.screenshot({ path: `artifacts/frontend-visual-captures/quick-search-${testInfo.project.name}.png`, fullPage: true })
})

