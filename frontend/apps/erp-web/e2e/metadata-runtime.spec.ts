import { expect, test } from '@playwright/test'

test('Document Runtime 元数据驱动列表、创建和编辑采购订单', async ({ page }, testInfo) => {
  const metadata = {
    doctype: 'Purchase Order',
    name: 'purchase_order',
    label: '采购订单',
    version: 1,
    fields: [
      { name: 'supplier', label: '供应商', type: 'Link', required: true, target: 'Supplier' },
      { name: 'order_date', label: '采购日期', type: 'Date', required: true },
      { name: 'delivery_date', label: '要求交货日期', type: 'Date' },
      { name: 'currency', label: '币种', type: 'Link', required: true, target: 'Currency' },
      { name: 'status', label: '状态', type: 'Select', dictionary: 'purchase_order_status', readOnly: true },
      { name: 'total_amount', label: '订单总金额', type: 'Money', readOnly: true, calculation: { operation: 'sum', table: 'items', field: 'amount', precision: 2 } },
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
        { name: 'amount', label: '金额', type: 'Money', readOnly: true, calculation: { operation: 'multiply', fields: ['quantity', 'unit_price'], precision: 2 } },
        { name: 'required_date', label: '要求到货日期', type: 'Date' },
      ],
    }],
    views: {
      list: {
        fields: ['supplier', 'order_date', 'delivery_date', 'status', 'total_amount'],
        filters: ['supplier', 'status', 'order_date'],
        quickFilters: ['supplier', 'order_date', 'status', 'delivery_date', 'total_amount'],
      },
      form: { sections: [
        { label: '基本信息', fields: ['supplier', 'order_date', 'delivery_date', 'currency'] },
        { label: '采购明细', fields: ['items'] },
      ] },
    },
  }
  const documentId = '00000000-0000-0000-0000-000000000099'
  let saved: Record<string, unknown> | null = null
  let version = 1
  const listRequests: Array<{ page: number; pageSize: number }> = []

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
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))

  // 编号配置 API 独立于 Metadata；不可用时仍应允许普通单据表单打开。
  await page.route('**/api/v1/number-rules', route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: '编号配置暂不可用' }),
  }))

  await page.route(url => url.pathname.startsWith('/api/v1/references/'), async route => {
    const url = new URL(route.request().url())
    const target = url.pathname.split('/').at(-1)
    const options: Record<string, { id: string; label: string; description?: string }[]> = {
      Supplier: [{ id: 'supplier-id', label: '供应商甲', description: 'SUP-001' }],
      Currency: [{ id: 'currency-id', label: 'CNY', description: '人民币' }],
      Item: [{ id: 'item-id', label: '物料甲', description: 'ITEM-001' }],
      Unit: [{ id: 'unit-id', label: 'EA', description: 'Each' }],
    }
    const selected = options[target ?? ''] ?? []
    const id = url.searchParams.get('id')
    if (id) {
      const option = selected.find(item => item.id === id)
      return route.fulfill({ status: option ? 200 : 404, contentType: 'application/json', body: JSON.stringify(option ?? {}) })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: selected }) })
  })

  await page.route(url => url.pathname === '/api/v1/documents/purchase_order', async route => {
    const method = route.request().method()
    if (method === 'GET') {
      const requestUrl = new URL(route.request().url())
      const requestedPage = Number(requestUrl.searchParams.get('page') ?? 1)
      const requestedPageSize = Number(requestUrl.searchParams.get('pageSize') ?? 20)
      listRequests.push({ page: requestedPage, pageSize: requestedPageSize })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: saved ? [saved] : [],
          total: saved ? 45 : 0,
          page: requestedPage,
          pageSize: requestedPageSize,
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
      supplier_display: '供应商甲',
      currency_display: 'CNY',
      items: Array.isArray(payload.items) ? (payload.items as Record<string, unknown>[]).map(row => ({
        ...row, item_display: '物料甲', unit_display: 'EA',
      })) : [],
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
  await expect(page.getByTestId('list-pagination')).toContainText('0 条记录')
  await expect(page.getByText('© 2026 ZTX · 制造业低代码 ERP 平台')).toHaveCount(0)
  await page.getByRole('button', { name: '新建' }).click()
  await expect(page.getByRole('heading', { name: '基本信息' })).toBeVisible()

  // Given 基本信息采用通用自动网格，When 检查分组内边距。
  const basicInfoGrid = page.getByTestId('form-field-grid').first()
  const basicInfoPadding = await basicInfoGrid.evaluate(grid => {
    const sectionStyle = getComputedStyle(grid.parentElement!)
    return {
      paddingLeft: sectionStyle.paddingLeft,
      paddingRight: sectionStyle.paddingRight,
    }
  })
  // Then 分组左右内边距保持 8px。
  expect(basicInfoPadding.paddingLeft).toBe('8px')
  expect(basicInfoPadding.paddingRight).toBe('8px')

  // Given 浏览器可用宽度逐步缩小，When 四列仍能保持 280px 时，Then 先压缩列间距而不是输入框宽度。
  const responsiveLayouts = await basicInfoGrid.evaluate(grid => {
    const section = grid.parentElement as HTMLElement
    const sectionStyle = getComputedStyle(section)
    const horizontalExtras =
      Number.parseFloat(sectionStyle.paddingLeft) +
      Number.parseFloat(sectionStyle.paddingRight) +
      Number.parseFloat(sectionStyle.borderLeftWidth) +
      Number.parseFloat(sectionStyle.borderRightWidth)
    const originalWidth = section.style.width
    const originalBoxSizing = section.style.boxSizing
    const measure = (gridWidth: number) => {
      section.style.boxSizing = 'border-box'
      section.style.width = (gridWidth + horizontalExtras) + 'px'
      grid.getBoundingClientRect()
      const gridStyle = getComputedStyle(grid)
      const firstField = grid.querySelector<HTMLElement>('[data-form-field-item]')!
      return {
        columns: gridStyle.gridTemplateColumns.trim().split(/\s+/).length,
        columnGap: Number.parseFloat(gridStyle.columnGap),
        fieldWidth: firstField.getBoundingClientRect().width,
      }
    }
    try {
      return [measure(1180), measure(1160), measure(1144), measure(1143)]
    } finally {
      section.style.width = originalWidth
      section.style.boxSizing = originalBoxSizing
    }
  })
  // Then 列间距从 20px 收缩到 8px，四列字段宽度保持 280px；空间仍不足时才换为三列。
  expect(responsiveLayouts[0].columns).toBe(4)
  expect(responsiveLayouts[0].columnGap).toBeCloseTo(20, 1)
  expect(responsiveLayouts[1].columns).toBe(4)
  expect(responsiveLayouts[1].columnGap).toBeLessThan(responsiveLayouts[0].columnGap)
  expect(responsiveLayouts[1].fieldWidth).toBeCloseTo(280, 1)
  expect(responsiveLayouts[2].columns).toBe(4)
  expect(responsiveLayouts[2].columnGap).toBeCloseTo(8, 1)
  expect(responsiveLayouts[2].fieldWidth).toBeCloseTo(280, 1)
  expect(responsiveLayouts[3].columns).toBe(3)
  expect(responsiveLayouts[3].columnGap).toBeCloseTo(20, 1)
  // Given 新建表单的必填字段尚未填写。
  const nativeValidation = await page.getByTestId('document-form').evaluate(root => ({
    formCount: root.querySelectorAll('form').length,
    requiredControls: [...root.querySelectorAll<HTMLInputElement>('[required]')].map(control => ({
      required: control.required,
      valid: control.checkValidity(),
    })),
  }))
  // Then 控件仍保留原生 required / constraint validity 语义，但保存由 ZTX 按钮和自有错误反馈控制，不触发原生提交气泡。
  expect(nativeValidation.formCount).toBe(0)
  expect(nativeValidation.requiredControls.length).toBeGreaterThan(0)
  expect(nativeValidation.requiredControls.every(control => control.required)).toBe(true)
  expect(nativeValidation.requiredControls.some(control => !control.valid)).toBe(true)
  await expect(page.getByTestId('document-save')).toHaveAttribute('type', 'button')
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  // Then 保存标准表单截图，供桌面视觉回归审查。
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-form-desktop.png', fullPage: true })

  await page.getByLabel('供应商').fill('供应商')
  await page.getByRole('option', { name: '供应商甲' }).click()
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-01')
  await page.getByLabel('要求交货日期', { exact: true }).fill('2026-12-03')
  await page.getByLabel('币种').fill('CNY')
  await page.getByRole('option', { name: 'CNY' }).click()
  await page.getByRole('button', { name: '添加明细' }).click()

  // Given FormView 明细表包含多个字段，When 检查真实滚动宽度，Then 仅在发生横向溢出时显示提示。
  const detailScroll = page.getByTestId('detail-table-scroll')
  await expect(detailScroll).toBeVisible()
  const detailDimensions = await detailScroll.evaluate(element => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }))
  const hasDetailOverflow = detailDimensions.scrollWidth > detailDimensions.clientWidth + 1
  // 将状态断言限定在当前明细字段区，避免其他 KeepAlive 页面中的同类提示互相干扰。
  const detailSection = detailScroll.locator('xpath=../..')
  const detailOverflowHint = detailSection.getByTestId('detail-table-overflow-hint')
  const detailRightCue = detailSection.getByTestId('detail-table-right-overflow-cue')
  const detailLeftCue = detailSection.getByTestId('detail-table-left-overflow-cue')
  expect(await detailOverflowHint.count()).toBe(hasDetailOverflow ? 1 : 0)
  if (testInfo.project.name === 'pad-portrait') expect(hasDetailOverflow).toBe(true)

  // Given 明细表已完成首轮布局，When 视口跨越 1024px 导航断点附近尺寸。
  // Then ResizeObserver 应按真实可用宽度同步更新溢出提示，不保留上一个视口的陈旧状态。
  const originalViewport = page.viewportSize()
  for (const width of [1024, 1025]) {
    await page.setViewportSize({ width, height: originalViewport!.height })
    const dimensions = await detailScroll.evaluate(element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }))
    const overflow = dimensions.scrollWidth > dimensions.clientWidth + 1
    await expect(detailOverflowHint).toHaveCount(overflow ? 1 : 0)
    await expect(detailRightCue).toHaveCount(overflow ? 1 : 0)
  }
  await page.setViewportSize(originalViewport!)
  await expect(detailOverflowHint).toHaveCount(hasDetailOverflow ? 1 : 0)
  await expect(detailRightCue).toHaveCount(hasDetailOverflow ? 1 : 0)
  if (hasDetailOverflow) {
    await expect(detailRightCue).toBeVisible()
    await expect(detailOverflowHint).toHaveText('可横向滚动查看全部字段')

    // When 用户横向滚动到最右侧，Then 右侧渐变消失并提示可向左返回。
    await detailScroll.evaluate(element => {
      element.scrollTo({ left: element.scrollWidth, behavior: 'instant' })
      element.dispatchEvent(new Event('scroll'))
    })
    await expect.poll(() => detailScroll.evaluate(element =>
      Math.max(0, element.scrollWidth - element.clientWidth - element.scrollLeft),
    )).toBeLessThanOrEqual(1)
    await expect(detailRightCue).toHaveCount(0)
    await expect(detailLeftCue).toBeVisible()
    await expect(detailOverflowHint).toHaveText('可向左滚动查看其他字段')

    // When 用户滚回最左侧，Then 左侧渐变消失，右侧查看更多提示重新出现。
    await detailScroll.evaluate(element => {
      element.scrollTo({ left: 0, behavior: 'instant' })
      element.dispatchEvent(new Event('scroll'))
    })
    await expect.poll(() => detailScroll.evaluate(element => Math.abs(element.scrollLeft)))
      .toBeLessThanOrEqual(1)
    await expect(detailLeftCue).toHaveCount(0)
    await expect(detailRightCue).toBeVisible()
    await expect(detailOverflowHint).toHaveText('可横向滚动查看全部字段')
  } else {
    await expect(detailRightCue).toHaveCount(0)
    await expect(detailLeftCue).toHaveCount(0)
  }

  const detailInputs = page.locator('tbody input')
  await detailInputs.nth(0).fill('物料')
  await page.getByRole('option', { name: '物料甲' }).click()
  await detailInputs.nth(1).fill('2')
  await detailInputs.nth(2).fill('EA')
  await page.getByRole('option', { name: 'EA' }).click()
  await detailInputs.nth(3).fill('12.5')
  await page.locator('tbody').getByLabel('要求到货日期', { exact: true }).fill('2026-12-05')

  // Given 用户已输入完整要求到货日期，When 检查真实输入框宽度。
  // Then 日期值应完整保留，并为 YYYY-MM-DD 与清除 / 日历操作留出足够空间。
  const detailDateInput = detailScroll.locator('tbody .ztx-date-input')
  await expect(detailDateInput).toHaveValue('2026-12-05')
  const detailDateInputBounds = await detailDateInput.boundingBox()
  expect(detailDateInputBounds).not.toBeNull()
  expect(detailDateInputBounds!.width).toBeGreaterThanOrEqual(176)

  // Given Pad 竖屏表格的操作列固定在右侧，When 查看删除行按钮。
  // Then 删除文案保持单行，右侧滚动渐变不得覆盖固定操作列。
  const deleteRowButton = page.getByRole('button', { name: '删除第 1 行' })
  await expect(deleteRowButton).toHaveCSS('white-space', 'nowrap')
  const deleteRowBounds = await deleteRowButton.boundingBox()
  expect(deleteRowBounds).not.toBeNull()
  expect(deleteRowBounds!.width).toBeGreaterThanOrEqual(48)
  if (hasDetailOverflow) {
    const rightCueBounds = await detailRightCue.boundingBox()
    expect(rightCueBounds).not.toBeNull()
    expect(rightCueBounds!.x + rightCueBounds!.width).toBeLessThanOrEqual(deleteRowBounds!.x + 1)
  }

  // Given FormView 明细表已填写真实物料、数量、单位、单价与日期。
  // When 在桌面、Pad 横屏和 Pad 竖屏保存当前明细滚动位置的页面画面。
  // Then 视觉证据可人工检查右侧提示、渐变、固定操作列和表单布局，不只依赖 DOM 断言。
  await page.getByTestId('detail-table-scroll').evaluate(element => { element.scrollLeft = 0 })
  await page.screenshot({
    path: `artifacts/frontend-visual-captures/purchase-order-form-${testInfo.project.name}-detail-overflow.png`,
    fullPage: true,
  })

  // Given 真实 FormView 明细表当前处于可滚动布局。
  // When 桌面视口扩展到 1440px，Then ResizeObserver 应检测无溢出并移除提示。
  if (testInfo.project.name === 'chromium') {
    const originalViewport = page.viewportSize()
    await page.setViewportSize({ width: 1440, height: 820 })
    await expect.poll(() => detailScroll.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await expect(detailOverflowHint).toHaveCount(0)
    await expect(detailRightCue).toHaveCount(0)

    // When 同一表单缩小到 Pad 竖屏宽度，Then 提示应重新出现且允许滚动查看全部字段。
    await page.setViewportSize({ width: 768, height: 1024 })
    await expect.poll(() => detailScroll.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(true)
    await expect(detailOverflowHint).toBeVisible()
    await expect(detailRightCue).toBeVisible()
    await page.setViewportSize(originalViewport!)
    await expect.poll(() => detailScroll.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(hasDetailOverflow)
  }

  // Given FormView 主表日期字段已填写，When 日期输入框获得焦点，Then 日历自动打开且不显示独立日历按钮。
  const mainOrderDateInput = page.getByLabel('采购日期', { exact: true })
  await mainOrderDateInput.focus()
  await expect(page.getByRole('button', { name: '打开采购日期日历', exact: true })).toHaveCount(0)
  const formDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(formDateCalendar).toBeVisible()
  const formCalendarBounds = await formDateCalendar.boundingBox()
  expect(formCalendarBounds).not.toBeNull()
  expect(formCalendarBounds!.x).toBeGreaterThanOrEqual(0)
  expect(formCalendarBounds!.y).toBeGreaterThanOrEqual(0)
  expect(formCalendarBounds!.x + formCalendarBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(formCalendarBounds!.y + formCalendarBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(await formDateCalendar.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(formDateCalendar).toBeHidden()

  // Given 明细表日期字段已填写，When 该行日期输入框获得焦点，Then Teleport 日历弹层打开且不被明细表滚动容器裁切。
  const detailOrderDateInput = page.locator('tbody input[aria-label="要求到货日期"]').first()
  await detailOrderDateInput.focus()
  await expect(page.locator('tbody').getByRole('button', { name: '打开要求到货日期日历', exact: true })).toHaveCount(0)
  const detailDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(detailDateCalendar).toBeVisible()
  const detailCalendarBounds = await detailDateCalendar.boundingBox()
  expect(detailCalendarBounds).not.toBeNull()
  expect(detailCalendarBounds!.x).toBeGreaterThanOrEqual(0)
  expect(detailCalendarBounds!.y).toBeGreaterThanOrEqual(0)
  expect(detailCalendarBounds!.x + detailCalendarBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(detailCalendarBounds!.y + detailCalendarBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(await detailDateCalendar.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(detailDateCalendar).toBeHidden()

  await expect(page.getByTestId('document-save')).toBeVisible()
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await page.getByTestId('document-edit').click()
  await expect(page).toHaveURL(new RegExp('/developer/documents/purchase_order/' + documentId))
  expect(saved?.supplier).toBe('supplier-id')
  expect(saved?.version).toBe(1)

  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-02')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  expect(saved?.version).toBe(2)
  expect(saved?.order_date).toBe('2026-12-02')
  expect((saved?.items as Record<string, unknown>[])[0].required_date).toBe('2026-12-05')

  await page.getByTestId('document-edit').click()

  // Given 已保存的采购订单，When 明细日期输入日历中不存在的日期并尝试保存。
  const versionBeforeInvalidChildDate = saved?.version
  await page.locator('tbody').getByLabel('要求到货日期', { exact: true }).fill('2026-02-30')
  // When 日期输入框聚焦后打开日历，用户按 Escape 先关闭日历，再执行保存。
  const childDateCalendar = page.getByRole('dialog', { name: '要求到货日期日历' })
  await expect(childDateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(childDateCalendar).toBeHidden()
  await page.getByTestId('document-save').click()
  await expect(page.getByText('请先修正日期字段后再保存。')).toBeVisible()
  await expect(page.getByTestId('detail-table-scroll').getByText('请输入有效日期（YYYY-MM-DD）')).toBeVisible()
  await expect(page.locator('tbody').getByLabel('要求到货日期', { exact: true })).toBeFocused()
  expect(saved?.version).toBe(versionBeforeInvalidChildDate)
  expect((saved?.items as Record<string, unknown>[])[0].required_date).toBe('2026-12-05')

  // Given 已保存的采购订单，When 日期字段输入日历中不存在的日期并尝试保存。
  const versionBeforeInvalidDate = saved?.version
  await page.getByLabel('采购日期', { exact: true }).fill('2026-02-30')
  // When 采购日期日历因输入框聚焦打开，用户按 Escape 先关闭日历，再执行保存。
  const orderDateCalendar = page.getByRole('dialog', { name: '采购日期日历' })
  await expect(orderDateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(orderDateCalendar).toBeHidden()
  await page.getByTestId('document-save').click()
  // Then 表单显示 ZTX 字段错误并阻止请求，服务端版本和值均不得被旧模型值覆盖。
  await expect(page.getByText('请先修正日期字段后再保存。')).toBeVisible()
  await expect(page.locator('#doc-order_date-error').getByText('请输入有效日期（YYYY-MM-DD）')).toBeVisible()
  await expect(page.getByLabel('采购日期', { exact: true })).toBeFocused()
  expect(saved?.version).toBe(versionBeforeInvalidDate)
  expect(saved?.order_date).toBe('2026-12-02')

  // Given：采购订单已保存，列表接口返回普通 accessor 字段。
  // When：用户返回采购订单列表。
  await page.goto('/developer/lists/purchase_order')
  // Then：采购日期、交货日期、状态和订单总金额均在普通单元格中可见。
  await expect(page.locator('td[data-column-id="order_date"]')).toContainText('2026-12-02')
  await expect(page.locator('td[data-column-id="delivery_date"]')).toContainText('2026-12-03')
  await expect(page.locator('td[data-column-id="status"]')).toContainText('未审核')
  await expect(page.locator('td[data-column-id="total_amount"]')).toContainText('25')
  // Then 关联字段继续使用可导航的自定义 renderer，金额字段按数值语义右对齐。
  await expect(page.locator('td[data-column-id="supplier"] button')).toContainText('供应商甲')
  await expect(page.locator('td[data-column-id="total_amount"]')).toHaveClass(/text-right/)
  // Given 采购订单列表远程返回 45 条记录，当前每页 20 条。
  const listPagination = page.getByTestId('list-pagination')
  await expect(listPagination).toBeVisible()
  await expect(listPagination).toContainText('第 1 / 3 页')

  // When 用户跳到第二页。
  await listPagination.getByRole('button', { name: '第 2 页' }).click()
  await expect.poll(() => listRequests.at(-1)).toEqual({ page: 2, pageSize: 20 })

  // When 用户从每页条数下拉框选择 10/页，Then 远程分页回到第一页并按新页大小请求。
  const pageSizeSelect = listPagination.getByRole('combobox', { name: '每页条数' })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '10/页', exact: true }).click()
  await expect.poll(() => listRequests.at(-1)).toEqual({ page: 1, pageSize: 10 })
  await expect(listPagination).toContainText('第 1 / 5 页')

  // Given 列表处于第 1 页、每页 10 条，When 用户跳到第 2 页并刷新。
  await listPagination.getByRole('button', { name: '第 2 页' }).click()
  await expect.poll(() => listRequests.at(-1)).toEqual({ page: 2, pageSize: 10 })
  await page.reload()

  // Then 每页条数和当前页从会话状态恢复，并继续使用远程分页请求。
  const restoredPagination = page.getByTestId('list-pagination')
  await expect(restoredPagination.getByRole('combobox', { name: '每页条数' })).toHaveText('10/页')
  await expect(restoredPagination).toContainText('第 2 / 5 页')
  await expect.poll(() => listRequests.at(-1)).toEqual({ page: 2, pageSize: 10 })

  // Given 当前分页为每页 10 条，When 选择“全部”，Then 后端收到 pageSize=0 且分页器收敛为单页。
  const restoredPageSizeSelect = restoredPagination.getByRole('combobox', { name: '每页条数' })
  await restoredPageSizeSelect.click()
  await page.getByRole('option', { name: '全部', exact: true }).click()
  await expect.poll(() => listRequests.at(-1)).toEqual({ page: 1, pageSize: 0 })
  await expect(restoredPagination).toContainText('第 1 / 1 页')
  await expect(restoredPageSizeSelect).toHaveText('全部')
  await restoredPageSizeSelect.click()
  await page.getByRole('option', { name: '10/页', exact: true }).click()
  await expect.poll(() => listRequests.at(-1)).toEqual({ page: 1, pageSize: 10 })

  // Then 保存标准列表与 DataGrid 截图，供桌面视觉回归审查。
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list-desktop.png', fullPage: true })

  // Given 用户在 Pad 竖屏查看采购订单列表。
  // When 在 768px 可用宽度下滚动表格区域查看全部业务字段。
  await page.setViewportSize({ width: 768, height: 1024 })

  // Given Pad 竖屏下存在多个不同类型的快速筛选字段。
  // When 视口宽度不足以容纳全部筛选框，Then 只允许筛选框在左侧区域内部换行，右侧筛选操作区保持单行并留在首行。
  const quickFilterFields = page.locator('[data-testid="list-quick-search"] [data-quick-filter-field]')
  const quickFilterRowTops = await quickFilterFields.evaluateAll(elements =>
    [...new Set(elements.map(element => Math.round(element.getBoundingClientRect().top)))],
  )
  expect(quickFilterRowTops.length).toBeGreaterThan(1)
  const toolbarActionBounds = await page.getByTestId('list-toolbar-actions').boundingBox()
  expect(toolbarActionBounds).not.toBeNull()
  expect(toolbarActionBounds!.height).toBeLessThanOrEqual(40)
  expect(Math.abs(toolbarActionBounds!.y - Math.min(...quickFilterRowTops))).toBeLessThanOrEqual(1)

  const topActions = page.getByTestId('list-toolbar-actions')
  await expect(topActions.getByRole('button', { name: '筛选' })).toBeVisible()
  await expect(topActions.getByRole('button', { name: '更多' })).toBeVisible()
  await expect(topActions.getByRole('button', { name: '新建' })).toBeVisible()

  const footerActions = page.getByTestId('list-footer-actions')
  await expect(footerActions.getByRole('button', { name: '导出' })).toBeVisible()
  await expect(footerActions.getByRole('button', { name: '刷新' })).toBeVisible()
  await expect(footerActions.getByRole('button', { name: '更多' })).toHaveCount(0)
  await expect(footerActions.getByRole('button', { name: '新建' })).toHaveCount(0)
  const paginationBounds = await page.getByTestId('list-pagination').boundingBox()
  const footerActionBounds = await footerActions.boundingBox()
  const footerBounds = await page.getByTestId('list-footer').boundingBox()
  expect(paginationBounds).not.toBeNull()
  expect(footerActionBounds).not.toBeNull()
  expect(footerBounds).not.toBeNull()
  expect(Math.abs(
    (paginationBounds!.y + paginationBounds!.height / 2) -
      (footerActionBounds!.y + footerActionBounds!.height / 2),
  )).toBeLessThan(2)
  expect(footerActionBounds!.x - (paginationBounds!.x + paginationBounds!.width)).toBeGreaterThanOrEqual(0)
  expect(footerActionBounds!.x - (paginationBounds!.x + paginationBounds!.width)).toBeLessThanOrEqual(12)
  expect(footerActionBounds!.x + footerActionBounds!.width).toBeLessThan(footerBounds!.x + footerBounds!.width - 24)
  const footerControlBounds = await Promise.all([
    page.getByRole('button', { name: '上一页' }).boundingBox(),
    page.getByRole('button', { name: '第 1 页' }).boundingBox(),
    page.getByRole('combobox', { name: '每页条数' }).boundingBox(),
    footerActions.getByRole('button', { name: '导出' }).boundingBox(),
    footerActions.getByRole('button', { name: '刷新' }).boundingBox(),
  ])
  expect(footerControlBounds.every(Boolean)).toBe(true)
  const heights = footerControlBounds.map(bounds => bounds!.height)
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
  const centers = footerControlBounds.map(bounds => bounds!.y + bounds!.height / 2)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2)
  const iconBounds = await Promise.all([
    footerActions.getByRole('button', { name: '导出' }).locator('svg').boundingBox(),
    footerActions.getByRole('button', { name: '刷新' }).locator('svg').boundingBox(),
  ])
  expect(iconBounds.every(Boolean)).toBe(true)
  expect(Math.abs(iconBounds[0]!.width - iconBounds[1]!.width)).toBeLessThan(1)
  expect(Math.abs(iconBounds[0]!.height - iconBounds[1]!.height)).toBeLessThan(1)
  expect(footerBounds!.height - Math.max(...heights)).toBeGreaterThanOrEqual(12)

  const gridRegion = page.getByTestId('data-grid-scroll-region')
  await expect(gridRegion).toBeVisible()
  // 将测试容器限制到小于表格内容宽度，验证真实溢出场景下仍可横向滚动；正常自适应布局不强制制造滚动条。
  await gridRegion.evaluate(element => {
    element.style.flex = 'none'
    element.style.width = '620px'
  })
  const gridDimensions = await gridRegion.evaluate(element => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }))
  // Then 表格允许横向滚动，表头仍固定在滚动区域顶部，关键业务列没有被压缩到不可读。
  expect(gridDimensions.scrollWidth).toBeGreaterThan(gridDimensions.clientWidth)
  await gridRegion.evaluate(element => { element.scrollLeft = element.scrollWidth })
  await expect.poll(() => gridRegion.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
  await expect(gridRegion.locator('thead th').first()).toHaveCSS('position', 'sticky')
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toBeInViewport()

  // Given 采购订单列表包含可调整列宽的表格，When 检查当前指针类型，Then 触屏设备的手柄命中区域应达到 40px，桌面保持紧凑。
  const resizeHandle = page.locator('.column-resize-handle').first()
  await expect(resizeHandle).toBeVisible()
  const isCoarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  await expect.poll(() => resizeHandle.evaluate(element => getComputedStyle(element).width))
    .toBe(isCoarsePointer ? '40px' : '12px')

  // Given：采购订单列表具有固定表头与筛选条件。
  // When：用户在较矮视口打开筛选 Popover。
  if (testInfo.project.name === 'chromium') await page.setViewportSize({ width: 1280, height: 600 })
  const filterTrigger = page.locator('button[aria-label="筛选"]')
  await filterTrigger.click()
  await expect(filterTrigger).toHaveAttribute('aria-expanded', 'true')
  const filterPanel = page.locator('[role="dialog"]').filter({ has: page.getByTestId('filter-group-actions') })
  await expect(filterPanel).toBeVisible()
  await expect(filterPanel).toHaveAttribute('aria-label', '筛选条件')

  // Then：筛选面板位于视口内，且浮层层级高于固定表头。
  const panelBounds = await filterPanel.boundingBox()
  const filterViewport = page.viewportSize()!
  const panelLayer = await filterPanel.evaluate(element => Number(getComputedStyle(element).zIndex))
  expect(panelBounds).not.toBeNull()
  expect(panelBounds!.x).toBeGreaterThanOrEqual(0)
  expect(panelBounds!.y).toBeGreaterThanOrEqual(0)
  expect(panelBounds!.x + panelBounds!.width).toBeLessThanOrEqual(filterViewport.width)
  expect(panelBounds!.y + panelBounds!.height).toBeLessThanOrEqual(filterViewport.height)
  expect(panelLayer).toBeGreaterThan(10)

  // When：在筛选面板内打开 Link 候选列表并选择供应商。
  const filterValue = filterPanel.getByRole('combobox', { name: '筛选值' })
  await filterValue.fill('供应商')
  const linkList = page.getByRole('listbox', { name: '关联选项' })
  const supplierOption = linkList.getByRole('option', { name: '供应商甲' })
  await expect(supplierOption).toBeVisible()

  // Then：子级候选列表也必须保持在视口内，且不被父级 Popover 裁切。
  const optionBounds = await supplierOption.boundingBox()
  expect(optionBounds).not.toBeNull()
  expect(optionBounds!.x).toBeGreaterThanOrEqual(0)
  expect(optionBounds!.y).toBeGreaterThanOrEqual(0)
  expect(optionBounds!.x + optionBounds!.width).toBeLessThanOrEqual(filterViewport.width)
  expect(optionBounds!.y + optionBounds!.height).toBeLessThanOrEqual(filterViewport.height)

  // When：选择关联项，父级筛选面板仍保持打开；第一次 Escape 只关闭子级候选列表。
  await supplierOption.click()
  await expect(filterPanel).toBeVisible()
  await filterValue.evaluate(element => (element as HTMLInputElement).blur())
  await filterValue.focus()
  await expect(linkList).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(linkList).toBeHidden()
  await expect(filterPanel).toBeVisible()

  // Given 采购订单高级筛选面板已打开，When 新增日期条件并选择采购日期字段。
  const addCondition = filterPanel.getByRole('button', { name: /添加条件/ })
  await addCondition.click()
  const dateField = filterPanel.getByRole('combobox', { name: '筛选字段' }).last()
  await dateField.click()
  await page.getByRole('option', { name: '采购日期', exact: true }).click()
  // Then 日期条件保持单行；快捷范围入口不占用筛选行空间，而放在日历弹层中。
  await expect(filterPanel).toBeVisible()
  await expect(filterPanel.getByLabel('筛选日期').last()).toBeVisible()
  await expect(filterPanel.getByRole('combobox', { name: '日期快捷范围' })).toHaveCount(0)
  await expect(filterPanel.getByRole('button', { name: '自定义区间' })).toHaveCount(0)

  // When 最后一个筛选日期输入框获得焦点，Then 日历自动打开并可选择本周快捷范围。
  const filterDateInput = filterPanel.getByRole('textbox', { name: '筛选日期' }).last()
  await filterDateInput.focus()
  const dateCalendar = page.getByRole('dialog', { name: '筛选日期日历' })
  await expect(dateCalendar).toBeVisible()
  const weeklyPreset = dateCalendar.getByRole('button', { name: '快捷范围：本周' })
  const weeklyPresetBounds = await weeklyPreset.boundingBox()
  expect(weeklyPresetBounds).not.toBeNull()
  expect(weeklyPresetBounds!.height).toBeGreaterThanOrEqual(40)
  await weeklyPreset.click()
  await expect(filterPanel).toBeVisible()
  const dateInputs = filterPanel.getByRole('textbox', { name: '筛选日期' })
  await expect(dateInputs).toHaveCount(2)
  await expect(dateInputs.nth(0)).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  await expect(dateInputs.nth(1)).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  // Given 快捷范围已生成两个普通条件，When 手动修改起止日期，Then 两端可分别编辑。
  await dateInputs.nth(0).fill('2026-11-01')
  await dateInputs.nth(1).fill('2026-11-30')
  await expect(dateInputs.nth(0)).toHaveValue('2026-11-01')
  await expect(dateInputs.nth(1)).toHaveValue('2026-11-30')

  // Given 日期输入框聚焦后打开日历，When 用户按第一次 Escape，Then 先关闭日期日历。
  await expect(dateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dateCalendar).toBeHidden()

  // Then 再按 Escape 才关闭父级筛选面板。
  await page.keyboard.press('Escape')
  await expect(filterPanel).toBeHidden()

  // When：打开导出 Dropdown。
  const exportTrigger = page.getByRole('button', { name: '导出' })
  await exportTrigger.click()
  const exportMenu = page.getByRole('menu')
  await expect(exportMenu).toBeVisible()

  // Then：Dropdown 位于视口内，Escape 关闭后焦点返回触发按钮。
  const menuBounds = await exportMenu.boundingBox()
  expect(menuBounds).not.toBeNull()
  expect(menuBounds!.x).toBeGreaterThanOrEqual(0)
  expect(menuBounds!.y).toBeGreaterThanOrEqual(0)
  const viewport = page.viewportSize()
  expect(viewport).not.toBeNull()
  expect(menuBounds!.x + menuBounds!.width).toBeLessThanOrEqual(viewport!.width)
  expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(viewport!.height)
  await page.keyboard.press('Escape')
  await expect(exportMenu).toBeHidden()
  await expect(exportTrigger).toBeFocused()
})
