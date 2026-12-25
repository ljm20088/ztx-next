import { mkdir, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'

const api = 'http://127.0.0.1:8080'

async function expectSoftDatePickerFocus(page: Page, input: Locator) {
  // Given 用户使用键盘进入日期输入框，When 日期控件获得焦点，Then 使用共享柔和焦点样式而非粗外扩 outline。
  await expect(input).toHaveClass(/ztx-control-focus/)
  const previousTargetFocused = await input.evaluate(element => {
    const selector = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const tabbable = [...document.querySelectorAll<HTMLElement>(selector)]
      .filter(candidate => candidate.getClientRects().length > 0 && getComputedStyle(candidate).visibility !== 'hidden')
    const targetIndex = tabbable.indexOf(element as HTMLElement)
    if (targetIndex <= 0) return false
    tabbable[targetIndex - 1]?.focus()
    return true
  })
  expect(previousTargetFocused).toBe(true)
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()

  const style = await input.evaluate(element => {
    const computed = getComputedStyle(element)
    const probe = document.createElement('span')
    probe.style.color = 'var(--ztx-primary)'
    document.body.append(probe)
    const primaryColor = getComputedStyle(probe).color
    probe.remove()
    return {
      outlineStyle: computed.outlineStyle,
      borderColor: computed.borderTopColor,
      primaryColor,
      boxShadow: computed.boxShadow,
    }
  })
  expect(style.outlineStyle).toBe('none')
  await expect.poll(() => input.evaluate(element => getComputedStyle(element).borderTopColor)).toBe(style.primaryColor)
  await expect.poll(() => input.evaluate(element => getComputedStyle(element).boxShadow)).toContain('2px')
}

async function expectSoftLinkSelectFocus(input: Locator) {
  // Given LinkSelect 输入框获得焦点，When 读取浏览器最终样式，Then 恢复柔和阴影而非深色外扩 outline。
  await expect(input).toBeFocused()
  const style = await input.evaluate(element => {
    const computed = getComputedStyle(element)
    const probe = document.createElement('span')
    probe.style.color = 'var(--ztx-primary)'
    document.body.append(probe)
    const primaryColor = getComputedStyle(probe).color
    probe.remove()
    return {
      outlineStyle: computed.outlineStyle,
      borderColor: computed.borderTopColor,
      primaryColor,
      boxShadow: computed.boxShadow,
    }
  })
  expect(style.outlineStyle).toBe('none')
  // Given LinkSelect 边框与阴影存在过渡，When 键盘焦点进入，Then 等待动画完成后再核对主题色。
  await expect.poll(() => input.evaluate(element => getComputedStyle(element).borderTopColor)).toBe(style.primaryColor)
  // Given 阴影由 CSS transition 展开，When 焦点动画完成，Then 最终扩展宽度达到 2px。
  await expect.poll(() => input.evaluate(element => getComputedStyle(element).boxShadow)).toContain('2px')
}

async function chooseZSelect(page: import('@playwright/test').Page, label: string, index: number, option: string) {
  await page.getByLabel(label).nth(index).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

test('真实 API：浏览器创建、保存、重新打开并查询采购订单', async ({ page, request }, testInfo) => {
  // 项目矩阵会并行执行同一用例；使用 UUID 后缀避免不同视口共享数据库时发生编码冲突。
  const suffix = randomUUID().replaceAll('-', '')
  const supplierName = 'Live UI Supplier ' + suffix
  const supplierCode = 'LUI-' + suffix
  const itemName = 'Live UI Item ' + suffix
  const supplierResponse = await request.post(api + '/api/v1/documents/supplier', {
    data: { supplier_code: supplierCode, supplier_name: supplierName, status: 'Active' },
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
  const documentForm = page.getByTestId('document-form')
  const formFooter = page.getByTestId('form-footer')
  await expect(page.getByTestId('document-save')).toBeVisible()
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  // Given 采购订单状态属于默认业务信息。
  // When 新建采购订单并查看默认表单。
  // Then 状态始终可见、只读，更多信息仍默认收起。
  const statusControl = page.getByRole('combobox', { name: '状态' })
  const moreInfoToggle = page.getByTestId('form-more-toggle')
  const sectionHeader = page.getByTestId('form-section-header').first()
  const originalViewport = page.viewportSize() ?? { width: 1280, height: 900 }
  const basicInfoGrid = page.getByTestId('form-field-grid').first()
  await expect(basicInfoGrid).toHaveAttribute('data-max-columns', '4')
  await expect(moreInfoToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(statusControl).toBeVisible()
  await expect(statusControl).toBeDisabled()
  await expect(statusControl).toContainText('未审核')
  await expect(page.getByLabel('备注', { exact: true })).toBeVisible()
  // Given 基本信息标题与展开图标并排显示。
  // When 测量标题和图标的位置。
  // Then 图标紧邻标题，不显示“更多信息”文字。
  const headingBounds = await sectionHeader.getByRole('heading', { name: '基本信息' }).boundingBox()
  const toggleBounds = await moreInfoToggle.boundingBox()
  expect(headingBounds).not.toBeNull()
  expect(toggleBounds).not.toBeNull()
  expect(toggleBounds!.x).toBeGreaterThanOrEqual(headingBounds!.x + headingBounds!.width - 1)
  expect(toggleBounds!.x - headingBounds!.x - headingBounds!.width).toBeLessThan(12)
  await moreInfoToggle.click()
  await expect(moreInfoToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(statusControl).toContainText('未审核')
  await expect(statusControl).toBeDisabled()
  // Given 常用字段与更多字段位于同一个自动网格。
  // When 展开更多信息并读取字段排列顺序。
  // Then 更多字段紧接常用字段，不插入独立的整行分隔项。
  const expandedFieldOrder = await basicInfoGrid.locator('[data-field-name]').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-field-name')),
  )
  expect(expandedFieldOrder).toEqual([
    'purchase_order_no', 'status', 'supplier', 'order_date', 'delivery_date',
    'contact_person', 'purchaser', 'currency', 'payment_terms', 'remarks',
    'trade_terms', 'destination', 'destination_port', 'carrier', 'supplier_order_no',
    'purchase_group', 'applicant', 'exchange_rate', 'language', 'contract_date',
  ])
  await moreInfoToggle.click()
  await expect(moreInfoToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(statusControl).toBeVisible()
  // Given 基本信息采用自动网格布局。
  // When 检查宽屏与窄屏下的列数。
  // Then 宽屏最多显示四列，输入控件随容器收缩，低于列宽下限时减少列数。
  // Given 基本信息网格在笔记本基准宽度下显示多列。
  // When 测量网格列间距及字段内部宽度。
  // Then 列间距固定 6px，字段输入控件占用列内剩余空间。
  await page.setViewportSize({ width: 2560, height: originalViewport.height })
  const sectionCard = basicInfoGrid.locator('xpath=..')
  const originalSectionStyle = await sectionCard.getAttribute('style')
  const setSectionContentWidth = (contentWidth: number) => sectionCard.evaluate((element, width) => {
    const style = getComputedStyle(element)
    const horizontalChrome = Number.parseFloat(style.paddingLeft) +
      Number.parseFloat(style.paddingRight) +
      Number.parseFloat(style.borderLeftWidth) +
      Number.parseFloat(style.borderRightWidth)
    ;(element as HTMLElement).style.width = (width + horizontalChrome) + 'px'
  }, contentWidth)
  const measureBasicInfoLayout = () => basicInfoGrid.evaluate(element => {
    const section = element.parentElement!
    const gridStyle = getComputedStyle(element)
    const firstField = element.querySelector<HTMLElement>('[data-form-field-item]')!
    const firstLabel = firstField.querySelector<HTMLElement>('.ztx-form-field__label')!
    const firstInput = firstField.querySelector<HTMLInputElement>('input')!
    return {
      columns: gridStyle.gridTemplateColumns.split(' ').length,
      trackWidth: firstField.getBoundingClientRect().width,
      columnGap: Number.parseFloat(gridStyle.columnGap),
      leftInset: element.getBoundingClientRect().left - section.getBoundingClientRect().left,
      labelWidth: firstLabel.getBoundingClientRect().width,
      fieldGap: Number.parseFloat(getComputedStyle(firstField).columnGap),
      inputWidth: firstInput.getBoundingClientRect().width,
    }
  })
  await setSectionContentWidth(1168)
  const wideFourColumnLayout = await measureBasicInfoLayout()
  expect(wideFourColumnLayout.columns).toBe(4)
  expect(wideFourColumnLayout.columnGap).toBe(6)
  await setSectionContentWidth(1144)
  const narrowingFourColumnLayout = await measureBasicInfoLayout()
  expect(narrowingFourColumnLayout.columns).toBe(4)
  expect(narrowingFourColumnLayout.columnGap).toBe(6)
  expect(narrowingFourColumnLayout.trackWidth).toBeLessThan(wideFourColumnLayout.trackWidth)
  expect(narrowingFourColumnLayout.inputWidth).toBeLessThan(wideFourColumnLayout.inputWidth)
  // Given 四列可用宽度到达每列 280px 的下限。
  // When 内容宽度为 1138px。
  // Then 仍保持四列，列间距始终为 6px。
  await setSectionContentWidth(1138)
  const compactFourColumnLayout = await measureBasicInfoLayout()
  expect(compactFourColumnLayout.columns).toBe(4)
  expect(compactFourColumnLayout.columnGap).toBe(6)
  expect(compactFourColumnLayout.trackWidth).toBeCloseTo(280, 0)
  expect(compactFourColumnLayout.inputWidth).toBeLessThan(narrowingFourColumnLayout.inputWidth)
  // Given 四列已达到最小宽度。
  // When 内容宽度再减少 1px。
  // Then 自动减少为三列，列间距仍为 6px。
  await setSectionContentWidth(1137)
  const threeColumnLayout = await measureBasicInfoLayout()
  expect(threeColumnLayout.columns).toBe(3)
  expect(threeColumnLayout.columnGap).toBe(6)
  // Given 三列布局每列达到 280px。
  // When 内容宽度再减少 1px。
  // Then 自动减少为两列且间距不变。
  await setSectionContentWidth(852)
  const compactThreeColumnLayout = await measureBasicInfoLayout()
  expect(compactThreeColumnLayout.columns).toBe(3)
  expect(compactThreeColumnLayout.trackWidth).toBeCloseTo(280, 0)
  await setSectionContentWidth(851)
  const twoColumnLayout = await measureBasicInfoLayout()
  expect(twoColumnLayout.columns).toBe(2)
  expect(twoColumnLayout.columnGap).toBe(6)
  // Given 两列布局每列达到 280px。
  // When 内容宽度再减少 1px。
  // Then 自动变为单列，网格仍使用固定 6px 列间距。
  await setSectionContentWidth(566)
  const compactTwoColumnLayout = await measureBasicInfoLayout()
  expect(compactTwoColumnLayout.columns).toBe(2)
  expect(compactTwoColumnLayout.trackWidth).toBeCloseTo(280, 0)
  await setSectionContentWidth(565)
  const oneColumnLayout = await measureBasicInfoLayout()
  expect(oneColumnLayout.columns).toBe(1)
  expect(oneColumnLayout.columnGap).toBe(6)
  await sectionCard.evaluate((element, style) => {
    if (style === null) element.removeAttribute('style')
    else element.setAttribute('style', style)
  }, originalSectionStyle)
  const basicInfoLayout = await measureBasicInfoLayout()
  expect(basicInfoLayout.labelWidth).toBe(96)
  expect(basicInfoLayout.fieldGap).toBe(8)
  expect(basicInfoLayout.leftInset).toBeGreaterThanOrEqual(8)
  expect(basicInfoLayout.leftInset).toBeLessThanOrEqual(10)
  await page.setViewportSize({ width: 2560, height: originalViewport.height })
  const sectionCard = basicInfoGrid.locator('xpath=..')
  const originalSectionStyle = await sectionCard.getAttribute('style')
  const setSectionContentWidth = (contentWidth: number) => sectionCard.evaluate((element, width) => {
    const style = getComputedStyle(element)
    const horizontalChrome = Number.parseFloat(style.paddingLeft) +
      Number.parseFloat(style.paddingRight) +
      Number.parseFloat(style.borderLeftWidth) +
      Number.parseFloat(style.borderRightWidth)
    ;(element as HTMLElement).style.width = (width + horizontalChrome) + 'px'
  }, contentWidth)
  const measureBasicInfoLayout = () => basicInfoGrid.evaluate(element => {
    const section = element.parentElement!
    const gridStyle = getComputedStyle(element)
    const firstField = element.querySelector<HTMLElement>('[data-form-field-item]')!
    const firstLabel = firstField.querySelector<HTMLElement>('.ztx-form-field__label')!
    const firstInput = firstField.querySelector<HTMLInputElement>('input')!
    return {
      columns: gridStyle.gridTemplateColumns.split(' ').length,
      trackWidth: firstField.getBoundingClientRect().width,
      columnGap: Number.parseFloat(gridStyle.columnGap),
      leftInset: element.getBoundingClientRect().left - section.getBoundingClientRect().left,
      labelWidth: firstLabel.getBoundingClientRect().width,
      fieldGap: Number.parseFloat(getComputedStyle(firstField).columnGap),
      inputWidth: firstInput.getBoundingClientRect().width,
    }
  })
  await setSectionContentWidth(1168)
  const wideFourColumnLayout = await measureBasicInfoLayout()
  expect(wideFourColumnLayout.columns).toBe(4)
  expect(wideFourColumnLayout.columnGap).toBe(8)
  await setSectionContentWidth(1144)
  const compactFourColumnLayout = await measureBasicInfoLayout()
  expect(compactFourColumnLayout.columns).toBe(4)
  expect(compactFourColumnLayout.columnGap).toBe(8)
  expect(compactFourColumnLayout.trackWidth).toBeCloseTo(280, 0)
  // Given 四列最小宽度及固定间距刚好放入卡片。
  // When 卡片再缩小 1px。
  // Then 切换为三列，列间距仍保持 8px。
  await setSectionContentWidth(1143)
  const threeColumnLayout = await measureBasicInfoLayout()
  expect(threeColumnLayout.columns).toBe(3)
  expect(threeColumnLayout.columnGap).toBe(8)
  await sectionCard.evaluate((element, style) => {
    if (style === null) element.removeAttribute('style')
    else element.setAttribute('style', style)
  }, originalSectionStyle)
  const basicInfoLayout = await measureBasicInfoLayout()
  expect(basicInfoLayout.labelWidth).toBe(96)
  expect(basicInfoLayout.fieldGap).toBe(8)
  expect(basicInfoLayout.leftInset).toBeGreaterThanOrEqual(8)
  expect(basicInfoLayout.leftInset).toBeLessThanOrEqual(10)
  await page.setViewportSize({ width: 2560, height: originalViewport.height })
  const wideGridColumns = await basicInfoGrid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  expect(wideGridColumns).toBe(4)
  await page.setViewportSize({ width: 390, height: originalViewport.height })
  const narrowGridColumns = await basicInfoGrid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  expect(narrowGridColumns).toBe(1)

  if (testInfo.project.name === 'notebook-13-chromium') {
    // Given 笔记本基准视口为 1440px，When 将可用宽度缩至 1280px，Then 表单仍可正常排列且页面本身不横向溢出。
    await page.setViewportSize({ width: 1280, height: originalViewport.height })
    const compactNotebookGridColumns = await basicInfoGrid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
    expect(compactNotebookGridColumns).toBeGreaterThanOrEqual(2)
    expect(compactNotebookGridColumns).toBeLessThanOrEqual(4)
    const compactNotebookPageWidth = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }))
    expect(compactNotebookPageWidth.content).toBeLessThanOrEqual(compactNotebookPageWidth.viewport)
    await expect(formFooter).toBeInViewport()
  }

  await page.setViewportSize(originalViewport)
  await expect(page.getByLabel('采购订单编号', { exact: true })).toBeVisible()
  await expect(page.getByLabel('要求交货日期', { exact: true })).toBeVisible()
  await expect(formFooter).toBeInViewport()
  const shortFormBounds = await documentForm.boundingBox()
  const shortFooterBounds = await formFooter.boundingBox()
  expect(shortFormBounds).not.toBeNull()
  expect(shortFooterBounds).not.toBeNull()
  expect(Math.abs(shortFooterBounds!.y + shortFooterBounds!.height - shortFormBounds!.y - shortFormBounds!.height)).toBeLessThan(2)
  // Given 采购订单 Metadata 标记了必填字段，When 表单渲染，Then 可见必填提示并向辅助技术暴露 required 语义。
  await expect(page.getByLabel('供应商', { exact: true })).toHaveAttribute('required', '')
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveAttribute('required', '')
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveAttribute('placeholder', '')
  await expect(page.getByLabel('币种', { exact: true })).toHaveAttribute('required', '')
  // Given 新建采购订单处于编辑模式，When 日期输入框获得焦点，Then 直接弹出日历且不显示独立日历图标。
  const orderDateInput = page.getByLabel('采购日期', { exact: true })
  await orderDateInput.focus()
  await expect(page.locator('[data-ztx-date-calendar]')).toBeVisible()
  await expect(page.getByRole('button', { name: '打开采购日期日历' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-ztx-date-calendar]')).toHaveCount(0)
  // Given 用户输入月、日为一位数的日期。
  // When 按 Tab 离开日期输入框。
  // Then 自动补齐为 YYYY-MM-DD，焦点跳过清除按钮。
  await orderDateInput.fill('2026-7-9')
  const orderDateClearButton = orderDateInput.locator('xpath=..').getByRole('button', { name: '清除日期' })
  await expect(orderDateClearButton).toHaveAttribute('tabindex', '-1')
  await orderDateInput.press('Tab')
  await expect(orderDateInput).toHaveValue('2026-07-09')
  await expect(orderDateClearButton).not.toBeFocused()

  const supplierInput = page.getByTestId('linked-supplier')
  await supplierInput.fill(supplierCode)
  await page.getByRole('option', { name: supplierCode + '|' + supplierName, exact: true }).click()
  const supplierCompositeDisplay = page.getByTestId('link-select-composite-display')
  // Given 供应商关联项已选中，When 鼠标悬停到组合字段，Then 清除入口才显示；移开后重新隐藏。
  const supplierClearButton = supplierInput.locator('xpath=..').getByRole('button', { name: '清除关联' })
  await expect(supplierClearButton).toHaveClass(/ztx-control-clear/)
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  const shrinkFactors = await supplierCompositeDisplay.evaluate(root => ({
    identifier: getComputedStyle(root.querySelector('[data-testid="link-select-identifier"]')!).flexShrink,
    label: getComputedStyle(root.querySelector('[data-testid="link-select-label"]')!).flexShrink,
  }))
  // Then 编号段的收缩系数高于名称段，空间不足时优先压缩编号。
  expect(shrinkFactors).toEqual({ identifier: '4', label: '1' })
  if (testInfo.project.name === 'notebook-13-chromium') {
    await page.mouse.move(0, 0)
    await expect(supplierClearButton).toHaveCSS('opacity', '0')
    await supplierInput.hover()
    await expect(supplierClearButton).toHaveCSS('opacity', '1')
    await page.mouse.move(0, 0)
    await expect(supplierClearButton).toHaveCSS('opacity', '0')
  }
  // Given 供应商编号和名称显示在同一个 Link 字段中。
  // When 清除当前供应商。
  // Then 关联值和名称同时清空，不残留旧显示值。
  await supplierClearButton.click()
  await expect(supplierInput).toHaveValue('')
  await expect(page.getByTestId('link-select-composite-display')).toHaveCount(0)

  // Given 供应商关联字段已清空。
  // When 重新搜索并选择供应商。
  // Then 编号与名称重新组合显示。
  await supplierInput.fill(supplierCode)
  await page.getByRole('option', { name: supplierCode + '|' + supplierName, exact: true }).click()
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)

  // Given 编辑态的组合关联字段。
  // When 与其他基础输入控件比较尺寸。
  // Then 控件高度、边框、圆角、背景、内边距和字号保持一致。
  const [supplierInputStyle, contactPersonStyle] = await Promise.all([
    supplierInput.evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
    page.getByLabel('联系人', { exact: true }).evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
  ])
  expect(supplierInputStyle).toEqual(contactPersonStyle)
  await page.getByLabel('联系人', { exact: true }).fill('采购联系人甲')
  await page.getByLabel('采购员', { exact: true }).fill('采购员甲')
  await page.getByLabel('付款条件', { exact: true }).fill('月结 30 天')
  await page.getByLabel('备注', { exact: true }).fill('测试采购订单备注')
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-02')
  await page.getByLabel('币种').fill('USD')
  await page.getByRole('option', { name: 'USD' }).click()

  // Given 非常用交易信息默认收起，When 展开并填写交易与人员补充信息，Then 字段应纳入同一网格并接受保存。
  await moreInfoToggle.click()
  await page.getByLabel('交易方式', { exact: true }).fill('FOB')
  await page.getByLabel('目的地', { exact: true }).fill('上海')
  await page.getByLabel('目的港', { exact: true }).fill('上海港')
  await page.getByLabel('承运人', { exact: true }).fill('测试承运商')
  await page.getByLabel('供应商订单号', { exact: true }).fill('SUP-SO-001')
  await page.getByLabel('采购组', { exact: true }).fill('机械采购组')
  await page.getByLabel('申请人', { exact: true }).fill('申请人甲')
  await page.getByLabel('汇率', { exact: true }).fill('7.125')
  await page.getByLabel('语言', { exact: true }).fill('中文')
  await page.getByLabel('合同日期', { exact: true }).fill('2026-11-30')
  await moreInfoToggle.click()

  await page.getByRole('button', { name: '添加明细' }).click()
  const itemCell = page.locator('[data-grid-cell="items-0-0"]')
  const unitCell = page.locator('[data-grid-cell="items-0-2"]')
  const quantityCell = page.locator('[data-grid-cell="items-0-3"]')
  const priceCell = page.locator('[data-grid-cell="items-0-4"]')
  // Given 采购明细 Metadata 定义了必填字段，When 新增明细行，Then 关联选择和数值输入均保留原生必填语义。
  await expect(itemCell).toHaveAttribute('required', '')
  await expect(unitCell).toHaveAttribute('required', '')
  await expect(quantityCell).toHaveAttribute('required', '')
  await expect(priceCell).toHaveAttribute('required', '')
  const firstRowDelete = page.getByRole('button', { name: '删除第 1 行' })
  await expect(firstRowDelete).toBeVisible()
  const deleteTarget = await firstRowDelete.boundingBox()
  expect(deleteTarget).not.toBeNull()
  expect(deleteTarget!.width).toBeGreaterThanOrEqual(40)
  expect(deleteTarget!.height).toBeGreaterThanOrEqual(40)
  expect(await firstRowDelete.evaluate(element => getComputedStyle(element).opacity)).toBe('1')
  // Given 明细表字段宽度超过可视区域，When 横向滚动到最右侧，Then 行号列和删除操作列仍固定在两侧。
  const detailScroll = page.getByTestId('detail-table-scroll')
  const detailScrollBounds = await detailScroll.boundingBox()
  expect(detailScrollBounds).not.toBeNull()
  const detailScrollWidth = await detailScroll.evaluate(element => ({ client: element.clientWidth, scroll: element.scrollWidth }))
  expect(detailScrollWidth.scroll).toBeGreaterThan(detailScrollWidth.client)
  await detailScroll.evaluate(element => { element.scrollLeft = element.scrollWidth })
  await expect.poll(() => detailScroll.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
  const pinnedIndexBounds = await detailScroll.locator('tbody tr').first().locator('td').first().boundingBox()
  const pinnedActionBounds = await detailScroll.locator('tbody tr').first().locator('td').last().boundingBox()
  expect(pinnedIndexBounds).not.toBeNull()
  expect(pinnedActionBounds).not.toBeNull()
  expect(Math.abs(pinnedIndexBounds!.x - detailScrollBounds!.x - 1)).toBeLessThan(3)
  expect(Math.abs(pinnedActionBounds!.x + pinnedActionBounds!.width - detailScrollBounds!.x - detailScrollBounds!.width + 1)).toBeLessThan(3)
  await detailScroll.evaluate(element => { element.scrollLeft = 0 })
  await itemCell.fill(itemName)
  await page.getByRole('option', { name: itemName }).click()
  await unitCell.fill('EA')
  await page.getByRole('option', { name: 'EA' }).click()
  await quantityCell.fill('0')
  await priceCell.fill('12.5')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购数量必须大于零').first()).toBeVisible()
  await expect(quantityCell).toHaveAttribute('aria-invalid', 'true')
  const quantityErrorId = await quantityCell.getAttribute('aria-describedby')
  expect(quantityErrorId).toBeTruthy()
  await expect(page.locator('#' + quantityErrorId)).toContainText('采购数量必须大于零')

  // Given 服务端返回明细字段错误，When 用户修正数量，Then 错误定位应清除且可继续保存。
  await quantityCell.fill('2')
  await quantityCell.press('Enter')
  await expect(priceCell).toBeFocused()
  await expect(page.getByText('25.00').first()).toBeVisible()
  await expect(quantityCell).not.toHaveAttribute('aria-invalid', 'true')
  // Given 明细金额由数量和单价计算，When 显示订单合计，Then 合计数值必须与“含税金额”列垂直对齐且不在底部操作区重复显示。
  const amountHeader = page.getByRole('columnheader', { name: '含税金额' })
  const detailSummaryValue = page.getByTestId('detail-summary-value')
  await expect(detailSummaryValue).toHaveText('25.00')
  const amountHeaderBounds = await amountHeader.boundingBox()
  const summaryValueBounds = await detailSummaryValue.boundingBox()
  expect(amountHeaderBounds).not.toBeNull()
  expect(summaryValueBounds).not.toBeNull()
  expect(Math.abs(
    amountHeaderBounds!.x + amountHeaderBounds!.width / 2 -
    summaryValueBounds!.x - summaryValueBounds!.width / 2,
  )).toBeLessThan(2)
  await expect(page.getByTestId('form-footer').getByText(/订单总金额/)).toHaveCount(0)

  // Given 明细行较多形成长表单，When 滚动到内容底部，Then 底部操作区仍固定可见且不会被内容挤压。
  for (let index = 0; index < 20; index++) {
    await page.getByRole('button', { name: '添加明细' }).click()
  }
  const longFormDimensions = await documentForm.evaluate(element => {
    element.scrollTop = element.scrollHeight
    return { scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }
  })
  expect(longFormDimensions.scrollHeight).toBeGreaterThan(longFormDimensions.clientHeight)
  await expect(formFooter).toBeInViewport()
  const formBounds = await documentForm.boundingBox()
  const footerBounds = await formFooter.boundingBox()
  expect(formBounds).not.toBeNull()
  expect(footerBounds).not.toBeNull()
  expect(footerBounds!.y + footerBounds!.height).toBeLessThanOrEqual(formBounds!.y + formBounds!.height + 1)
  // Given 长表单验证结束，When 移除测试新增的空明细行，Then 原有有效明细保持不变。
  for (let rowNumber = 21; rowNumber >= 2; rowNumber--) {
    await page.getByRole('button', { name: '删除第 ' + rowNumber + ' 行' }).click()
  }
  await expect(page.getByRole('button', { name: '删除第 1 行' })).toBeVisible()
  await expect(detailSummaryValue).toHaveText('25.00')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page).toHaveURL(/\/developer\/documents\/purchase_order\/[0-9a-f-]+/)
  const orderUrl = page.url()
  const orderId = new URL(orderUrl).pathname.split('/').at(-1)!
  const saved = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(saved.supplier).toBe(supplier.id)
  expect(Number(saved.total_amount)).toBe(25)
  expect((saved.items as Record<string, unknown>[])[0]?.item).toBe(item.id)

  // Given 已保存的采购订单。
  // When 浏览器重新打开单据。
  // Then API 数据恢复到表单，状态字段仍显示未审核且保持只读。
  await page.reload()
  await expect(supplierInput).toHaveAttribute('href', '/developer/documents/Supplier/' + supplier.id)
  await expect(supplierInput).toHaveText(supplierCode + '|' + supplierName)
  const editButton = page.getByTestId('document-edit')
  await expect(editButton).toBeVisible()
  await expect(editButton).toHaveText('编辑')
  await expect(page.getByTestId('form-section-header').getByText('更多信息')).toHaveCount(0)
  await expect(page.getByTestId('form-more-toggle')).toHaveAttribute('aria-label', '展开更多信息')
  await expect(page.getByLabel('联系人', { exact: true })).toBeDisabled()
  // Given 已保存单据处于只读模式。
  // When 查看供应商组合关联字段。
  // Then 单一字段使用原生链接，支持文本复制、悬停下划线和浏览器新标签页打开。
  await expect(supplierInput).toHaveAttribute('href', '/developer/documents/Supplier/' + supplier.id)
  await expect(supplierInput).not.toBeDisabled()
  await supplierInput.hover()
  await expect(supplierInput).toHaveCSS('text-decoration-line', 'underline')
  await supplierInput.selectText()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(supplierCode + '|' + supplierName)
  if (testInfo.project.name === 'notebook-13-chromium') {
    const supplierTabPromise = page.context().waitForEvent('page')
    await supplierInput.click({ button: 'middle' })
    const supplierTab = await supplierTabPromise
    await supplierTab.waitForLoadState('domcontentloaded')
    await expect(supplierTab).toHaveURL(new RegExp('/developer/documents/Supplier/' + supplier.id + '
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
    page.getByLabel('联系人', { exact: true }).evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
  ])
  expect(supplierReadonlyStyle).toEqual(contactReadonlyStyle)
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  // Given 已保存单据处于只读模式，When 查看日期和关联控件，Then 不显示清除或日历入口。
  await expect(page.getByRole('button', { name: '清除日期' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '清除关联' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开采购日期日历' })).toHaveCount(0)
  await expect(page.getByLabel('联系人', { exact: true })).toHaveValue('采购联系人甲')
  await expect(page.getByLabel('采购员', { exact: true })).toHaveValue('采购员甲')
  await expect(page.getByLabel('付款条件', { exact: true })).toHaveValue('月结 30 天')
  const reloadedStatus = page.getByRole('combobox', { name: '状态' })
  await expect(reloadedStatus).toBeVisible()
  await expect(reloadedStatus).toContainText('未审核')
  await expect(reloadedStatus).toBeDisabled()
  await expect(reloadedStatus.locator('svg')).toHaveCount(0)
  await supplierInput.click()
  await expect(page).toHaveURL(new RegExp('/developer/documents/Supplier/' + supplier.id))
  await expect(page.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
  await page.goBack()
  await expect(supplierInput).toHaveRole('link')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await page.getByTestId('form-more-toggle').click()
  await expect(page.getByLabel('交易方式', { exact: true })).toHaveValue('FOB')
  await expect(page.getByLabel('目的地', { exact: true })).toHaveValue('上海')
  await expect(page.getByLabel('目的港', { exact: true })).toHaveValue('上海港')
  await expect(page.getByLabel('承运人', { exact: true })).toHaveValue('测试承运商')
  await expect(page.getByLabel('供应商订单号', { exact: true })).toHaveValue('SUP-SO-001')
  await expect(page.getByLabel('采购组', { exact: true })).toHaveValue('机械采购组')
  await expect(page.getByLabel('申请人', { exact: true })).toHaveValue('申请人甲')
  await expect(page.getByLabel('汇率', { exact: true })).toHaveValue('7.125')
  await expect(page.getByLabel('语言', { exact: true })).toHaveValue('中文')
  await expect(page.getByLabel('合同日期', { exact: true })).toHaveValue('2026-11-30')
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('测试采购订单备注')

  // Given 采购订单处于编辑模式，When 修改备注并保存，Then 保存后恢复只读状态，不再出现编辑取消操作。
  await page.getByTestId('document-edit').click()
  await expect(page.getByLabel('联系人', { exact: true })).toBeEnabled()
  await expect(supplierInput).toHaveAttribute('role', 'combobox')
  await expect(supplierInput).not.toHaveAttribute('readonly', '')
  // Given 用户重新进入编辑模式，When 检查字段清除入口，Then 有值的可编辑关联和日期字段显示统一清除操作。
  await expect(basicInfoGrid.getByRole('button', { name: '清除关联' })).toHaveCount(2)
  await expect(basicInfoGrid.getByRole('button', { name: '清除日期' })).toHaveCount(2)
  await page.getByLabel('备注', { exact: true }).fill('编辑模式保存的备注')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await expect(page.getByTestId('document-save')).toHaveText('保存')
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await expect(page.getByLabel('联系人', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('编辑模式保存的备注')
  await expect(page.getByLabel('备注', { exact: true })).toBeDisabled()
  await expect(page.getByTestId('document-cancel-edit')).toHaveCount(0)


  // Given 列表中需要至少两页数据，When 准备独立供应商的订单，Then 分页查询可以覆盖第二页。
  for (let index = 0; index < 21; index++) {
    const pageSupplierResponse = await request.post(api + '/api/v1/documents/supplier', {
      data: {
        supplier_code: 'LUI-PAGE-' + suffix + '-' + index,
        supplier_name: 'List Page Supplier ' + suffix + '-' + index,
        status: 'Active',
      },
    })
    expect(pageSupplierResponse.ok()).toBeTruthy()
    const pageSupplier = await pageSupplierResponse.json() as { id: string }
    const pageOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
      data: {
        supplier: pageSupplier.id,
        currency: '00000000-0000-0000-0000-000000000102',
        order_date: '2026-12-01',
        items: [{
          item: item.id,
          unit: '00000000-0000-0000-0000-000000000104',
          quantity: 1,
          unit_price: 10,
        }],
      },
    })
    expect(pageOrderResponse.ok()).toBeTruthy()
  }

  // Given 列表已有超过一页的记录，When 进入第二页，Then 页码和数据均由服务端分页返回。
  const observedListRequests: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/documents/purchase_order')) observedListRequests.push(request.url())
  })
  const initialListResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('filters') === null
  })
  await page.goto('/developer/lists/purchase_order')
  await initialListResponse
  // Given 列表已完成 Metadata 和首屏数据加载，When Metadata 配置的快速搜索字段显示，Then 各字段独立呈现。
  await expect(page.getByRole('combobox', { name: '供应商' })).toBeVisible()
  await expect(page.locator('input[aria-label="采购日期"]')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '状态', exact: true })).toBeVisible()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()
  // Given 采购订单列表首屏已加载，When 检查表格左侧结构，Then 行号固定在复选框之前。
  await expect(page.locator('thead th').first()).toHaveText('#')
  await expect(page.locator('thead th').nth(1).getByRole('checkbox')).toBeVisible()
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('1')

  // Given 真实 API 列表已渲染采购订单数据，When 检查数值对齐、自定义 renderer 和滚动区域。
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toHaveClass(/text-right/)
  const supplierLink = page.locator('td[data-column-id="supplier"] button').first()
  await expect(supplierLink).toBeVisible()
  // Given 采购订单列表有真实数据，When 点击当前行的供应商 Link，Then 打开对应供应商档案。
  await supplierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/Supplier/')
  await expect(page.getByLabel('供应商名称', { exact: true })).toBeVisible()
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  const supplierTab = workspaceTabs.locator('.workspace-tab[aria-current="page"]')
  await expect(supplierTab).toBeVisible()
  await expect(supplierTab).toContainText('供应商 · ')
  expect(await supplierTab.innerText()).not.toContain('属性')

  // Given 供应商档案已打开，When 浏览器返回，Then 原采购订单列表仍可继续操作。
  await page.goBack()
  await expect(page.locator('td[data-column-id="supplier"] button').first()).toBeVisible()

  // Given 采购订单列表有真实数据，When 用户勾选第一条订单，Then 已选数量与当前行复选框同步。
  const listPaginationBeforeSwitch = page.getByTestId('list-pagination')
  const selectedBeforeTabSwitch = page.getByRole('checkbox', { name: '选择第 1 行' })
  await selectedBeforeTabSwitch.check()
  await expect(listPaginationBeforeSwitch).toContainText('已选 1 条')

  // Given 采购订单列表有真实数据，When 点击采购订单业务编号，Then 打开当前采购订单；日期等普通字段不导航。
  const identifierLink = page.locator('td[data-column-id="purchase_order_no"] button').first()
  await expect(identifierLink).toBeVisible()
  const visibleOrderNumber = (await identifierLink.innerText()).trim()
  await expect(page.locator('td[data-column-id="order_date"] button')).toHaveCount(0)
  await identifierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/purchase_order/')
  await expect(page.getByLabel('采购订单编号', { exact: true })).toHaveValue(visibleOrderNumber)
  const purchaseOrderTab = page.getByRole('navigation', { name: '工作区标签' })
    .locator('.workspace-tab-item').filter({ hasText: visibleOrderNumber }).locator('.workspace-tab')
  await expect(purchaseOrderTab).toHaveText(`${visibleOrderNumber}属性`)

  // Given 当前采购订单已打开且列表之前勾选了一条记录，When 用户在工作区标签栏切回采购订单列表。
  const purchaseListTab = workspaceTabs.getByRole('button', { name: '采购订单', exact: true })
  await expect(purchaseListTab).toBeVisible()
  const firstListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/developer/lists/purchase_order')
  await firstListReloadAfterTabSwitch
  await expect(page.locator('td[data-column-id="purchase_order_no"] button').first()).toBeVisible()

  // Then 相同业务记录仍保持勾选，分页摘要仍显示一条已选记录，而不是因重新请求同一页被清空。
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  // When 再次切到单据标签并切回列表，Then 选择状态仍然跟随记录 ID 稳定恢复。
  await purchaseOrderTab.click()
  await expect(page.getByTestId('document-form')).toBeVisible()
  const secondListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await secondListReloadAfterTabSwitch
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  const liveGridRegion = page.getByTestId('data-grid-scroll-region')
  await expect(liveGridRegion).toBeVisible()
  await expect(liveGridRegion.locator('thead th').first()).toHaveCSS('position', 'sticky')

  // Given 桌面或 Pad 触屏设备，When 检查列宽手柄的真实命中区域。
  const liveResizeHandle = page.locator('.column-resize-handle').first()
  await expect(liveResizeHandle).toBeVisible()
  const isCoarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  await expect(liveResizeHandle).toHaveCSS('width', isCoarsePointer ? '40px' : '12px')
  // Given Pad 没有稳定 Hover 状态，When 显示列宽调整手柄，Then 触屏设备仍应看到可操作的视觉分隔线。
  const resizeIndicatorOpacity = await liveResizeHandle.evaluate(element => getComputedStyle(element, '::after').opacity)
  expect(resizeIndicatorOpacity).toBe(isCoarsePointer ? '1' : '0')
  const originalColumnWidth = Number(await liveResizeHandle.getAttribute('aria-valuenow'))
  await liveResizeHandle.focus()
  await page.keyboard.press('ArrowRight')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth + 16))
  await page.keyboard.press('ArrowLeft')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth))

  // Given 桌面列表有三项 Metadata 快速搜索，When 切换到 Pad 竖屏宽度，Then 仅快速筛选区换行，右侧筛选入口固定在顶端。
  const desktopViewport = page.viewportSize()
  if (!desktopViewport) throw new Error('浏览器视口尺寸不可用')
  await page.setViewportSize({ width: 768, height: 1024 })
  if (isCoarsePointer) {
    // Then Pad 竖屏下表格仍保留业务列宽，通过横向滚动访问最右侧关键字段。
    const padGridDimensions = await liveGridRegion.evaluate(element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }))
    expect(padGridDimensions.scrollWidth).toBeGreaterThan(padGridDimensions.clientWidth)
    await liveGridRegion.evaluate(element => { element.scrollLeft = element.scrollWidth })
    await expect.poll(() => liveGridRegion.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await expect(page.locator('td[data-column-id="total_amount"]').first()).toBeInViewport()
  }
  const quickSearchRegion = page.getByTestId('list-quick-search')
  const toolbarRegion = page.getByTestId('list-toolbar-actions')
  await expect(quickSearchRegion).toBeVisible()
  await expect(toolbarRegion).toBeVisible()
  // Then 快速搜索只使用 placeholder 与 aria 名称，不额外渲染可见字段标签。
  await expect(quickSearchRegion.locator('label')).toHaveCount(0)
  const padSearchBounds = await quickSearchRegion.boundingBox()
  const padToolbarBounds = await toolbarRegion.boundingBox()
  const padQuickFields = await Promise.all([
    page.getByRole('combobox', { name: '供应商' }).boundingBox().then(bounds => ({ label: '供应商', bounds })),
    page.locator('input[aria-label="采购日期"]').locator('..').boundingBox().then(bounds => ({ label: '采购日期', bounds })),
    quickSearchRegion.getByRole('combobox', { name: '状态', exact: true }).boundingBox().then(bounds => ({ label: '状态', bounds })),
  ])
  console.log('[Pad quick-search field bounds]', JSON.stringify(padQuickFields))
  expect(padSearchBounds).not.toBeNull()
  expect(padToolbarBounds).not.toBeNull()
  expect(Math.abs(padToolbarBounds!.y - padSearchBounds!.y)).toBeLessThan(2)
  expect(padSearchBounds!.x + padSearchBounds!.width).toBeLessThanOrEqual(padToolbarBounds!.x + 1)
  expect(padToolbarBounds!.x + padToolbarBounds!.width).toBeLessThanOrEqual(768)
  for (const field of padQuickFields) {
    expect(field.bounds, field.label + ' 快速搜索控件').not.toBeNull()
    expect(field.bounds!.width, field.label + ' 快速搜索控件宽度').toBeGreaterThanOrEqual(140)
    expect(field.bounds!.x, field.label + ' 快速搜索控件左边界').toBeGreaterThanOrEqual(0)
    expect(field.bounds!.x + field.bounds!.width, field.label + ' 快速搜索控件右边界').toBeLessThanOrEqual(768)
  }
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list-pad-portrait.png', fullPage: true })

  // Given Pad 竖屏列表表格存在横向溢出，When 用户聚焦滚动区域，Then 可通过键盘访问并看到滚动提示。
  const gridRegion = page.getByRole('region', { name: '数据表格，可横向滚动查看全部字段' })
  await expect(gridRegion).toBeVisible()
  await expect(gridRegion).toHaveAttribute('tabindex', '0')
  await expect.poll(() => gridRegion.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  // Given 前面的触屏命中测试可能已滚动到表格右侧，When 验证初始提示，Then 先回到最左侧确保提示状态一致。
  await gridRegion.evaluate(element => { element.scrollLeft = 0 })
  await expect.poll(() => gridRegion.evaluate(element => element.scrollLeft)).toBe(0)
  await expect(page.getByText('可横向滚动查看全部字段')).toBeVisible()
  await gridRegion.focus()
  await expect(gridRegion).toBeFocused()

  // When 用户滚动到表格最右侧，Then 固定选择列仍贴合滚动区域左边缘，滚动提示同步告知可向左返回。
  const gridBounds = await gridRegion.boundingBox()
  expect(gridBounds).not.toBeNull()
  await gridRegion.hover()
  const initialHorizontalScroll = await gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
  })
  expect(initialHorizontalScroll.max).toBeGreaterThan(0)
  // 将指针固定在冻结行号单元格；普通文本单元格可能触发 Tooltip 并截获后续滚轮事件。
  const wheelTarget = gridRegion.locator('tbody tr').first().locator('td').first()
  // 发送多次真实水平滚轮输入；个别输入可能被浏览器合并或忽略，不以单次滚动是否推进作为失败条件。
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const currentScroll = await gridRegion.evaluate(element => {
      const style = getComputedStyle(element)
      const scrollportWidth = element.offsetWidth -
        (Number.parseFloat(style.borderLeftWidth) || 0) -
        (Number.parseFloat(style.borderRightWidth) || 0)
      return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
    })
    if (currentScroll.left >= currentScroll.max - 1) break
    await wheelTarget.hover()
    await page.mouse.wheel(1200, 0)
    await page.waitForTimeout(100)
  }
  // 最终仍必须真实抵达滚动容器右边界；不以 scrollLeft > 0 代替最右端验收。
  await expect.poll(() => gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return element.scrollLeft + scrollportWidth >= element.scrollWidth - 1
  }), { interval: 50, timeout: 5_000 }).toBe(true)
  const selectionCellBounds = await gridRegion.locator('tbody tr').first().locator('td').first().boundingBox()
  expect(selectionCellBounds).not.toBeNull()
  expect(Math.abs(selectionCellBounds!.x - gridBounds!.x - 1)).toBeLessThan(3)
  await expect.poll(() => page.getByText('已到最右侧，可向左滚动查看').count()).toBe(1)
  // Then 最右侧业务字段必须实际进入视口，而不是仅有非零滚动偏移。
  await expect(page.locator('th[data-column-id="total_amount"]').first()).toBeInViewport()

  await page.setViewportSize(desktopViewport)

  // Given 采购订单列表已加载，When 核对控件与表格尺寸，Then 实际渲染高度必须与共享 Design Tokens 一致。
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  // Given 采购订单包含日期和金额字段，When 列表渲染，Then 日期居中、金额右对齐且数字等宽。
  const orderDateCell = page.locator('td[data-column-id="order_date"]').first()
  const totalAmountCell = page.locator('td[data-column-id="total_amount"]').first()
  await expect(page.locator('th[data-column-id="order_date"]')).toHaveClass(/text-center/)
  await expect(orderDateCell).toHaveClass(/text-center/)
  await expect(page.locator('th[data-column-id="total_amount"]')).toHaveClass(/text-right/)
  await expect(totalAmountCell).toHaveClass(/text-right/)
  expect(await orderDateCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  expect(await totalAmountCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  const renderedHeights = await page.evaluate(() => ({
    input: getComputedStyle(document.querySelector('input[aria-label="采购日期"]')!).height,
    smallButton: getComputedStyle(document.querySelector('.ztx-button')!).height,
    filterButton: getComputedStyle(document.querySelector('button[aria-label="筛选"]')!).height,
    refreshButton: getComputedStyle(document.querySelector('button[aria-label="刷新"]')!).height,
    tableHeader: getComputedStyle(document.querySelector('thead tr')!).height,
    tableRow: Number.parseFloat(getComputedStyle(document.querySelector('tbody tr')!).height),
  }))
  const { tableRow, ...exactHeights } = renderedHeights
  // Pad 触屏设备采用 40px 触控目标；桌面端保持紧凑尺寸。
  expect(exactHeights).toMatchObject(isCoarsePointer ? {
    input: '40px',
    smallButton: '40px',
    filterButton: '40px',
    refreshButton: '40px',
  } : {
    input: '32px',
    smallButton: '28px',
    filterButton: '30px',
    refreshButton: '32px',
  })
  // DataGrid 在 coarse-pointer 下使用 40px 表头 / 行高；桌面保持 36px / 32px，边框与设备像素比允许 1px 误差。
  const expectedGridHeader = isCoarsePointer ? 40 : 36
  const expectedGridRow = isCoarsePointer ? 40 : 32
  expect(Math.abs(Number.parseFloat(exactHeights.tableHeader) - expectedGridHeader)).toBeLessThanOrEqual(1)
  expect(Math.abs(tableRow - expectedGridRow)).toBeLessThanOrEqual(1)
  // 通过日期快速搜索验证 21 条记录分页，条件必须作为结构化 filters 发送到服务端。
  const dateQuickInput = page.locator('input[aria-label="采购日期"]')
  await expect(dateQuickInput).toHaveAttribute('placeholder', '采购日期')
  // Given 快速搜索日期控件已显示，When 聚焦输入框，Then 必须使用 ZTX 主题焦点样式而非浏览器默认黑色轮廓。
  await expectSoftDatePickerFocus(page, dateQuickInput)
  await dateQuickInput.blur()
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await dateQuickInput.focus()
  await dateQuickInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })
  await dateQuickInput.blur()
  // Given 日期快速搜索为空，When 用户输入日期并按 Enter，Then 浏览器应真实发出结构化服务端查询请求。
  const dateFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  const dateFilterResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  // Given 日期快速搜索控件已显示，When 用户输入日期并按 Enter，Then 通过公开 v-model 事件立即触发服务端查询。
  await dateQuickInput.fill('2026-12-01')
  await dateQuickInput.press('Enter')
  const observedDateRequest = await dateFilterRequest
  const dateQuery = new URL(observedDateRequest.url()).searchParams
  expect(dateQuery.get('filters')).toContain('"field":"order_date"')
  expect(dateQuery.get('filters')).toContain('"value":"2026-12-01"')
  const dateFilterResponse = await dateFilterResponsePromise
  const dateFilterResult = await dateFilterResponse.json() as { total: number }
  // Given Playwright 失败重试可能保留上一次已提交的数据，When 按本测试日期查询，Then 至少应命中本轮创建的 21 张订单，并以 API 总数核对界面分页信息。
  expect(dateFilterResult.total, '日期筛选至少应命中本轮创建的 21 张订单').toBeGreaterThanOrEqual(21)
  await expect(page.getByTestId('list-pagination')).toContainText(dateFilterResult.total + ' 条记录')

  // Given 日期快速搜索已应用，When 清空单个字段，Then 应立即发送不含该字段的查询并回到第一页。
  const clearedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('page') === '1'
  })
  await dateQuickInput.fill('')
  await clearedDateResponse

  // Given 日期快速搜索已清空，When 输入值后不按 Enter，Then 防抖到期后仍应自动发起服务端查询。
  const debouncedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"order_date"') &&
      filters.includes('"value":"2026-12-01"')
  })
  await dateQuickInput.fill('2026-12-01')
  await debouncedDateResponse
  console.log('Observed purchase-order list requests:', observedListRequests)
  const pagination = page.getByRole('navigation', { name: '列表分页' })
  await expect(pagination).toBeVisible()
  await expect(pagination).toContainText(dateFilterResult.total + ' 条记录')
  // Given 当前页有可选记录，When 勾选一行，Then 分页摘要和导出菜单显示相同的已选数量。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await expect(pagination).toContainText('已选 1 条')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /导出已选记录（1）/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '第 2 页' })).toBeVisible()
  const pageTwoResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/documents/purchase_order?') && response.url().includes('page=2'))
  await page.getByRole('button', { name: '第 2 页' }).click()
  await pageTwoResponse
  await expect(pagination).toContainText('已选 0 条')
  await expect(page.getByRole('button', { name: '第 2 页' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')
  await expect(page.getByRole('row')).toHaveCount(Math.min(20, dateFilterResult.total - 20) + 1)

  // Given 用户位于筛选结果第 2 页，When 导出全部查询结果，Then 使用 pageSize=0 请求完整结果且不改变当前分页。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const allQueryExportMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allQueryExportMenu).toBeVisible()
  const allQueryExportResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"') &&
      (url.searchParams.get('filters') ?? '').includes('"value":"2026-12-01"')
  })
  const allQueryExportDownloadPromise = page.waitForEvent('download')
  await allQueryExportMenu.click()
  const allQueryExportResponse = await allQueryExportResponsePromise
  expect(allQueryExportResponse.ok()).toBeTruthy()
  const allQueryExportData = await allQueryExportResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allQueryExportData.pageSize).toBe(0)
  expect(allQueryExportData.total).toBe(dateFilterResult.total)
  expect(allQueryExportData.items).toHaveLength(dateFilterResult.total)
  const allQueryExportDownload = await allQueryExportDownloadPromise
  expect(allQueryExportDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const allQueryExportXlsx = await readFile((await allQueryExportDownload.path())!)
  const allQueryExportWorkbook = allQueryExportXlsx.toString('utf8')
  expect(allQueryExportXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(allQueryExportWorkbook.match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)
  await expect(pagination).toContainText(`第 2 / ${Math.ceil(dateFilterResult.total / 20)} 页`)
  await expect(page.locator('tbody tr')).toHaveCount(Math.min(20, dateFilterResult.total - 20))
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')

  // Given 日期筛选结果进入第 2 页，When 从每页条数下拉框选择“全部”，Then PostgreSQL API 返回全部匹配记录。
  const pageSizeSelect = pagination.getByRole('combobox', { name: '每页条数' })
  await expect(pageSizeSelect).toHaveText('20/页')
  const allRowsResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"')
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '全部', exact: true }).click()
  const allRowsResponse = await allRowsResponsePromise
  const allRowsResult = await allRowsResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allRowsResult.pageSize).toBe(0)
  expect(allRowsResult.total).toBe(dateFilterResult.total)
  expect(allRowsResult.items).toHaveLength(dateFilterResult.total)
  await expect(pagination).toContainText('第 1 / 1 页')
  // Then 无本地分页的 DataGrid 必须把服务端返回的所有匹配记录全部渲染出来。
  await expect(page.locator('tbody tr')).toHaveCount(dateFilterResult.total)

  // Then 分页本身已切换为“全部”时，不重复展示“导出当前页”，但保留全部查询结果入口。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toHaveCount(0)
  const allLoadedRowsMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allLoadedRowsMenu).toBeVisible()
  // Given 分页器已加载全部结果，When 导出全部查询结果，Then 直接复用页面数据，不重复请求 pageSize=0。
  const redundantAllExportRequests: string[] = []
  const captureRedundantAllExportRequest = (request: import('@playwright/test').Request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('pageSize') === '0') {
      redundantAllExportRequests.push(request.url())
    }
  }
  page.on('request', captureRedundantAllExportRequest)
  const loadedRowsDownloadPromise = page.waitForEvent('download')
  await allLoadedRowsMenu.click()
  const loadedRowsDownload = await loadedRowsDownloadPromise
  page.off('request', captureRedundantAllExportRequest)
  expect(redundantAllExportRequests).toHaveLength(0)
  expect(loadedRowsDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const loadedRowsXlsx = await readFile((await loadedRowsDownload.path())!)
  expect(loadedRowsXlsx.toString('utf8').match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)

  // Given 全部记录已验证，When 恢复每页 20 条并回到第 2 页，Then 后续刷新测试仍保持原有场景。
  const restorePageSizeResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '20'
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '20/页', exact: true }).click()
  await restorePageSizeResponse
  const restoredPageTwoResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2'
  })
  await page.getByRole('button', { name: '第 2 页' }).click()
  await restoredPageTwoResponse

  // Given 分页区已显示，When 检查桌面与 Pad 实际布局，Then 页码按钮符合设备触控尺寸。
  const paginationBounds = await pagination.boundingBox()
  const pageNumberBounds = await page.getByRole('button', { name: '第 2 页' }).boundingBox()
  expect(paginationBounds).not.toBeNull()
  expect(pageNumberBounds).not.toBeNull()
  if (isCoarsePointer) {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(40)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(40)
  } else {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(32)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(32)
  }

  // Given 快速搜索与原有顶部操作同时呈现，When 检查顶部工具栏，Then 筛选、更多、新建仍在右侧，快速筛选区可独立换行。
  const searchBounds = await page.locator('input[aria-label="采购日期"]').boundingBox()
  const quickSearchBounds = await page.getByTestId('list-quick-search').boundingBox()
  const toolbarBounds = await page.getByTestId('list-toolbar-actions').boundingBox()
  const filterBounds = await page.getByRole('button', { name: '筛选', exact: true }).boundingBox()
  expect(searchBounds).not.toBeNull()
  expect(quickSearchBounds).not.toBeNull()
  expect(toolbarBounds).not.toBeNull()
  expect(filterBounds).not.toBeNull()
  const isPadViewport = await page.evaluate(() => window.innerWidth <= 1200)
  if (isPadViewport) {
    expect(Math.abs(toolbarBounds!.y - quickSearchBounds!.y)).toBeLessThan(2)
    expect(quickSearchBounds!.x + quickSearchBounds!.width).toBeLessThanOrEqual(toolbarBounds!.x + 1)
    const workspaceBounds = await page.locator('.workspace-main').boundingBox()
    expect(workspaceBounds).not.toBeNull()
    expect(toolbarBounds!.x + toolbarBounds!.width).toBeLessThanOrEqual(workspaceBounds!.x + workspaceBounds!.width)
  } else {
    expect(Math.abs(
      (searchBounds!.y + searchBounds!.height / 2) - (filterBounds!.y + filterBounds!.height / 2),
    )).toBeLessThan(3)
    expect(filterBounds!.x).toBeGreaterThan(searchBounds!.x)
  }

  // Given 顶部原有操作与列表底栏操作均已呈现，When 检查按钮位置，Then 筛选、更多、新建留在顶部，只有导出、刷新位于底栏。
  const topActionGroup = page.getByTestId('list-toolbar-actions')
  const topActionBounds = await Promise.all(['筛选', '更多', '新建'].map(async label =>
    topActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(topActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < topActionBounds.length; index++) {
    expect(Math.abs(
      (topActionBounds[index]!.y + topActionBounds[index]!.height / 2) -
        (topActionBounds[0]!.y + topActionBounds[0]!.height / 2),
    )).toBeLessThan(3)
    expect(topActionBounds[index]!.x).toBeGreaterThan(topActionBounds[index - 1]!.x)
  }

  const footerActionGroup = page.getByTestId('list-footer-actions')
  const footerActionBounds = await Promise.all(['导出', '刷新'].map(async label =>
    footerActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(footerActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < footerActionBounds.length; index++) {
    expect(Math.abs(
      (footerActionBounds[index]!.y + footerActionBounds[index]!.height / 2) -
        (footerActionBounds[0]!.y + footerActionBounds[0]!.height / 2),
    )).toBeLessThan(2)
    expect(footerActionBounds[index]!.height).toBe(footerActionBounds[0]!.height)
    expect(footerActionBounds[index]!.x).toBeGreaterThan(footerActionBounds[index - 1]!.x)
  }
  const pagerBounds = await pagination.boundingBox()
  expect(pagerBounds).not.toBeNull()
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeGreaterThanOrEqual(0)
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeLessThanOrEqual(12)
  const sharedBounds = await Promise.all([
    page.getByRole('button', { name: '上一页' }).boundingBox(),
    page.getByRole('combobox', { name: '每页条数' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '导出' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).boundingBox(),
  ])
  expect(sharedBounds.every(Boolean)).toBe(true)
  const heights = sharedBounds.map(bounds => bounds!.height)
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
  const centers = sharedBounds.map(bounds => bounds!.y + bounds!.height / 2)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2)
  const icons = await Promise.all([
    footerActionGroup.getByRole('button', { name: '导出' }).locator('svg').boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).locator('svg').boundingBox(),
  ])
  expect(icons.every(Boolean)).toBe(true)
  expect(Math.abs(icons[0]!.width - icons[1]!.width)).toBeLessThan(1)
  expect(Math.abs(icons[0]!.height - icons[1]!.height)).toBeLessThan(1)
  await expect(footerActionGroup.getByRole('button', { name: '更多' })).toHaveCount(0)
  await expect(footerActionGroup.getByRole('button', { name: '新建' })).toHaveCount(0)
  // Given 导出入口可用，When 打开导出菜单，Then 只有统一入口并显示当前页导出动作。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Given 更多菜单打开，When 查看辅助动作，Then 刷新不在更多菜单中。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /刷新/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Given 当前位于第 2 页，When 点击独立刷新按钮，Then 保留页码和快速搜索条件；Escape 已关闭菜单，无需点击页面中央以免误触表格行。
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeVisible()
  const refreshResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2' &&
      (url.searchParams.get('filters') ?? '').includes('2026-12-01')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshResponse
  // Given 快速搜索输入使用 ZTX 统一输入控件，When 聚焦，Then 使用主题色边框和柔和焦点环，不出现浏览器默认黑色轮廓。
  const quickDateInput = page.locator('input[aria-label="采购日期"]')
  await expect(quickDateInput).toHaveAttribute('placeholder', '采购日期')
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await expectSoftDatePickerFocus(page, quickDateInput)
  await quickDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })

  // Given 用户选择供应商，When 提交 Link 快速搜索，Then 服务端查询使用关联记录 ID。
  await page.locator('input[aria-label="采购日期"]').fill('')
  const initialSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') && url.searchParams.get('q') === supplierName
  })
  const supplierFocusInput = page.getByRole('combobox', { name: '供应商' })
  await supplierFocusInput.fill(supplierName)
  await expectSoftLinkSelectFocus(supplierFocusInput)
  const linkFocusViewport = page.viewportSize()
  await supplierFocusInput.screenshot({
    path: `artifacts/frontend-visual-captures/link-select-focused-${linkFocusViewport?.width ?? 'unknown'}x${linkFocusViewport?.height ?? 'unknown'}.png`,
  })
  expect((await initialSupplierSearchResponse).ok()).toBeTruthy()
  const linkOptions = page.getByRole('listbox', { name: '关联选项' })
  await expect(linkOptions).toBeVisible()
  const linkOverlayStyle = await linkOptions.evaluate(element => ({
    position: getComputedStyle(element).position,
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(linkOverlayStyle.position).toBe('fixed')
  expect(linkOverlayStyle.zIndex).toBeGreaterThan(10)
  // Then 子级关联候选浮层也必须完整处于视口内，不能被页面边缘或滚动容器裁切。
  const linkOptionsBounds = await linkOptions.boundingBox()
  const linkViewport = page.viewportSize()
  expect(linkOptionsBounds).not.toBeNull()
  expect(linkOptionsBounds!.x).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.y).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.x + linkOptionsBounds!.width).toBeLessThanOrEqual(linkViewport!.width)
  expect(linkOptionsBounds!.y + linkOptionsBounds!.height).toBeLessThanOrEqual(linkViewport!.height)
  await page.getByRole('option', { name: supplierName }).click()
  const supplierFilterResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('combobox', { name: '供应商' }).press('Enter')
  await supplierFilterResponse
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')

  // Given 供应商 Link 快速搜索已生效，When 同时输入采购日期，Then 两个 Metadata 快速搜索条件以 AND 组合发送给服务端。
  const multiFieldResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"order_date"') && filters.includes('"value":"2026-12-02"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('2026-12-02')
  const multiFieldResult = await (await multiFieldResponse).json() as { total: number }
  expect(multiFieldResult.total).toBe(1)
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  // Given 两字段 AND 查询已验证，When 清空日期字段，Then 后续高级筛选仅保留供应商快速搜索条件。
  const dateClearedResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      !filters.includes('"field":"order_date"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('')
  await dateClearedResponse

  // Given 快速搜索已定位目标供应商，When 再创建同一供应商的另一张日期不同的订单，Then 复杂条件可以区分 AND 与 OR。
  const secondOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-03',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(secondOrderResponse.ok()).toBeTruthy()

  // Given 同一供应商有两张日期不同的订单，When 构建嵌套 AND/OR 条件，Then 只命中满足两个 AND 条件的目标订单。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const filterDialog = page.locator('[role="dialog"][aria-label="筛选条件"]')
  await expect(filterDialog).toBeVisible()
  // Given 初次打开普通筛选面板，When 查看默认内容，Then 直接展示字段、操作符和值控件（文本值或日期值）。
  await expect(page.getByLabel('筛选字段')).toBeVisible()
  await expect(page.getByLabel('筛选操作符')).toBeVisible()
  await expect(page.locator('[aria-label="筛选值"], [aria-label="筛选日期"]').first()).toBeVisible()
  // Given 基础筛选面板已打开，When 保存视觉证据，Then 可直接检查默认紧凑布局与按钮锚点。
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-basic.png', fullPage: true })
  const dialogBounds = await filterDialog.boundingBox()
  expect(dialogBounds).not.toBeNull()
  expect(dialogBounds!.width).toBeLessThanOrEqual(500)
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.y).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const filterOverlayStyle = await filterDialog.evaluate(element => ({
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(filterOverlayStyle.zIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(filterDialog).not.toBeVisible()
  // Given 筛选面板已关闭，When 重新打开后点击面板外的列表页脚，Then 面板应因外部交互关闭。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await page.locator('footer').first().click({ position: { x: 8, y: 8 } })
  await expect(filterDialog).not.toBeVisible()
  // Given 用户再次打开筛选面板，When 继续编辑高级条件，Then 面板状态应可正常恢复。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await expect(page.getByRole('button', { name: '+ 添加条件组' })).toHaveCount(0)
  await page.getByRole('button', { name: '高级条件' }).click()
  // Given 用户展开高级条件，When 保存视觉证据，Then 可检查 AND/OR 条件组的实际布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  await page.getByTestId('add-root-filter-group').click()
  // Given 默认条件行仍为空，When 转入嵌套条件组验证，Then 删除未填写的占位条件，避免它影响实际查询。
  await page.getByRole('button', { name: '删除条件' }).first().click()
  const nestedGroups = page.getByRole('group', { name: '嵌套筛选条件组' })
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '关闭')
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 1, '供应商')
  await chooseZSelect(page, '筛选操作符', 1, '等于')
  // Given 第二个嵌套条件是 Supplier Link，When 输入供应商名称，Then 只定位该组内真实的 Link combobox，避免与普通枚举 ZSelect 的同名可访问标签混淆。
  const advancedSupplierInput = nestedGroups.nth(0).locator('input[role="combobox"][aria-label="筛选值"]')
  await expect(advancedSupplierInput).toBeVisible()
  const advancedSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await advancedSupplierInput.fill(supplierName)
  await expect(advancedSupplierInput).toHaveValue(supplierName)
  expect((await advancedSupplierSearchResponse).ok()).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  await page.getByRole('option', { name: supplierName }).click()
  // 关联选项位于 body Teleport 中，但选择后不能关闭外层筛选面板。
  await expect(filterDialog).toBeVisible()
  await expect(page.getByTestId('add-root-filter-group')).toBeVisible()

  // Given 第一组条件无法匹配当前未审核单据，When 增加第二个 AND 组，Then OR 组合仍能命中目标单据。
  await page.getByTestId('add-root-filter-group').click()
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 2, '采购日期')
  await chooseZSelect(page, '筛选操作符', 2, '等于')
  const advancedDateInput = page.getByLabel('筛选日期', { exact: true })
  await expect(advancedDateInput).toHaveAttribute('placeholder', '')
  // Given 真实采购订单高级筛选中的日期字段，When 日期输入框获得焦点，Then 日历自动打开且不显示独立日历按钮。
  await advancedDateInput.focus()
  await expect(page.getByRole('button', { name: '打开筛选日期日历', exact: true })).toHaveCount(0)
  const advancedDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(advancedDateCalendar).toBeVisible()
  const advancedCalendarBounds = await advancedDateCalendar.boundingBox()
  expect(advancedCalendarBounds).not.toBeNull()
  expect(advancedCalendarBounds!.x).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.y).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.x + advancedCalendarBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(advancedCalendarBounds!.y + advancedCalendarBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const advancedCalendarZIndex = await advancedDateCalendar.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))
  expect(advancedCalendarZIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(advancedDateCalendar).toBeHidden()
  await advancedDateInput.fill('2026-12-02')
  // Given 高级筛选日期值已填写，Then 输入本身有足够文本空间，不被清除按钮挤压。
  const advancedDateInputBounds = await advancedDateInput.boundingBox()
  expect(advancedDateInputBounds).not.toBeNull()
  expect(advancedDateInputBounds!.width).toBeGreaterThanOrEqual(190)
  // Given 高级筛选的日期值由 ZDatePicker 渲染，When 聚焦，Then 焦点样式与快速搜索保持一致。
  await expectSoftDatePickerFocus(page, advancedDateInput)
  await advancedDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/filter-date-focused.png' })
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 3, '状态')
  await chooseZSelect(page, '筛选操作符', 3, '等于')
  // 日期条件现在由独立的 ZDatePicker 提供名称“筛选日期”，因此这里只剩三个“筛选值”控件（含关联输入）。
  // Given 状态条件位于第二个嵌套条件组，When 选择未审核状态，Then 只操作该组内真实的 ZSelect，避免全页重复 aria-label 导致定位漂移。
  const nestedStatusValue = nestedGroups.nth(1).getByRole('combobox', { name: '筛选值', exact: true })
  await nestedStatusValue.click()
  const nestedStatusOptions = page.getByRole('listbox')
  await expect(nestedStatusOptions).toBeVisible()
  await nestedStatusOptions.getByRole('option', { name: '未审核', exact: true }).click()
  // Given 两个嵌套 AND 条件组已填写，When 保存视觉证据，Then 可检查完整高级筛选布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  // Then 用户看到“关闭 / 未审核”，但查询树中的状态仍使用稳定值 Closed / Draft。
  const localizedStatusFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"value":"Closed"') && filters.includes('"value":"Draft"')
  })
  await page.getByRole('button', { name: '应用筛选' }).click()
  const localizedStatusRequest = await localizedStatusFilterRequest
  const localizedStatusFilters = new URL(localizedStatusRequest.url()).searchParams.get('filters') ?? ''
  expect(localizedStatusFilters).toContain('"value":"Closed"')
  expect(localizedStatusFilters).toContain('"value":"Draft"')
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  await expect(page.getByText('状态：未审核')).toHaveCount(0)
  // Given 快速搜索和高级筛选共生效五条条件，When 查看筛选按钮，Then 显示统一条件数量并提供一键清除。
  const filterButton = page.getByRole('button', { name: '筛选', exact: true })
  await expect(filterButton).toContainText('5')
  const clearAllResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && !url.searchParams.has('filters')
  })
  await page.getByRole('button', { name: '清除所有筛选条件' }).click()
  await clearAllResponse
  await expect(filterButton).not.toContainText('5')

  // Given 当前列表按默认最后更新时间排序，When 点击采购日期表头，Then 服务端收到升序排序请求。
  const sortedResponse = page.waitForResponse(response =>
    response.url().includes('sortField=order_date') && response.url().includes('sortDirection=asc'))
  await liveGridRegion.getByRole('button', { name: '采购日期', exact: true }).click()
  await sortedResponse
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list.png', fullPage: true })

  // Given 列表可能包含其他测试遗留的历史记录，When 重新按当前供应商快速搜索，Then 目标订单进入当前页。
  const supplierQuickSearch = page.getByRole('combobox', { name: '供应商' })
  // 清空后重新输入，确保即使输入框保留了旧显示文本，也会触发新的关联搜索。
  await supplierQuickSearch.fill('')
  const supplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await supplierQuickSearch.fill(supplierName)
  const supplierSearchResult = await supplierSearchResponse
  expect(supplierSearchResult.ok()).toBeTruthy()
  const supplierSearchData = await supplierSearchResult.json() as { items: Array<{ label: string }> }
  expect(supplierSearchData.items.some(option => option.label === supplierName)).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  const targetSupplierResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('option', { name: supplierName }).click()
  await targetSupplierResponse
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)

  // Given 列表中的目标采购订单，When 打开并返回列表，Then 搜索与筛选状态由工作区恢复。
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.getByTestId('document-edit').click()
  const saveButton = page.getByTestId('document-save')
  // 先编辑字段使表单进入 dirty 状态；干净表单禁用保存按钮是正常的防误操作行为。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-03')
  await expect(saveButton).toBeEnabled()

  // Given 已加载且有未保存修改的未审核单据，When 另一个请求先更新版本，Then 当前表单提交旧版本必须提示乐观锁冲突。
  const beforeConflict = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  const originalLine = (beforeConflict.items as Record<string, unknown>[])[0]!
  const originalVersion = Number(beforeConflict.version)
  expect(originalVersion).toBeGreaterThan(0)
  const concurrent = await request.put(api + '/api/v1/documents/purchase_order/' + orderId, {
    data: {
      version: originalVersion,
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-04',
      items: [{
        id: originalLine.id,
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(concurrent.ok()).toBeTruthy()
  expect(Number((await concurrent.json()).version)).toBe(originalVersion + 1)
  await saveButton.click()
  await expect(page.getByText('这张采购订单已被其他用户修改。请重新加载最新版本后再继续。')).toBeVisible()
  await page.getByRole('button', { name: '重新加载最新版本' }).click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-04')
  await page.getByRole('button', { name: '编辑', exact: true }).click()

  // Given 已重新加载服务端最新版本，When 再次修改并保存，Then 新版本应成功持久化。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-05')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  const updated = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(updated.version).toBe(originalVersion + 2)
  expect(updated.order_date).toBe('2026-12-05')

  // Given 列表仍保留快速搜索与已应用筛选，When 清除筛选，Then 只清空筛选条件而保留快速搜索。
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')

  // Given 当前供应商快速搜索与表头排序已生效，When 再应用状态筛选，Then 刷新必须完整保留搜索、筛选、排序和页码。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '未审核')
  await page.getByRole('button', { name: '应用筛选' }).click()
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')
  const refreshWithQuery = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('sortField') === 'order_date' &&
      url.searchParams.get('sortDirection') === 'asc' &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"status"') && filters.includes('Draft')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshWithQuery

  // Given 当前页有两条符合条件的采购订单，When 选中其中一条并导出已选记录，Then XLSX 工作簿只能包含表头和这一条记录。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const selectedExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /导出已选记录（1）/ }).click()
  const selectedDownload = await selectedExport
  expect(selectedDownload.suggestedFilename()).toBe('purchase_order-selected.xlsx')
  const selectedXlsx = await readFile((await selectedDownload.path())!)
  const selectedWorkbook = selectedXlsx.toString('utf8')
  expect(selectedXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(selectedWorkbook).toContain('xl/worksheets/sheet1.xml')
  expect(selectedWorkbook.match(/<row r=/g)).toHaveLength(2)
  expect(selectedWorkbook).toContain(supplierName)

  // Given 已选记录导出完成，When 导出当前页，Then XLSX 工作簿应包含当前页两条记录而非仅选中行。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const pageExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出当前页' }).click()
  const pageDownload = await pageExport
  expect(pageDownload.suggestedFilename()).toBe('purchase_order-page.xlsx')
  const pageXlsx = await readFile((await pageDownload.path())!)
  const pageWorkbook = pageXlsx.toString('utf8')
  expect(pageXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(pageWorkbook.match(/<row r=/g)).toHaveLength(3)
  expect(pageWorkbook.match(new RegExp(supplierName, 'g'))).toHaveLength(2)

  // Given 快速搜索输入框位于更多菜单之外，When 点击更多菜单外的快速搜索输入框，Then 菜单应关闭且输入值保持不变。
  const outsideMenuTarget = await page.locator('input[aria-label="采购日期"]').boundingBox()
  expect(outsideMenuTarget).not.toBeNull()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await page.mouse.click(
    outsideMenuTarget!.x + outsideMenuTarget!.width / 2,
    outsideMenuTarget!.y + outsideMenuTarget!.height / 2,
  )
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)

  // Given 快速搜索、筛选和排序均已设置，When 选择更多菜单中的清除查询条件，Then 所有查询条件清空并回到第一页。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const clearQueryResponses: string[] = []
  const captureClearQueryResponse = (response: import('@playwright/test').Response) => {
    const url = new URL(response.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null) {
      clearQueryResponses.push(response.url())
    }
  }
  page.on('response', captureClearQueryResponse)
  const clearQueryResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null
  })
  await page.getByRole('menuitem', { name: '清除查询条件' }).click()
  await clearQueryResponse
  await page.waitForLoadState('networkidle')
  page.off('response', captureClearQueryResponse)
  expect(clearQueryResponses).toHaveLength(1)
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue('')
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '更多' })).toBeVisible()
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '新建' })).toBeVisible()

  // Given 当前采购订单列表有数据，When 将日期筛选为不存在的日期，Then 显示区别于真正空列表的无搜索结果状态。
  const noSearchResults = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      (url.searchParams.get('filters') ?? '').includes('1900-01-01')
  })
  await page.locator('input[aria-label="采购日期"]').fill('1900-01-01')
  await noSearchResults
  await expect(page.getByRole('status').filter({ hasText: '未找到匹配记录' })).toBeVisible()
  await expect(page.getByRole('button', { name: '清除搜索条件' })).toBeVisible()
  // Given 日期输入框聚焦后打开日历浮层。
  // When 用户先按 Escape 关闭日历。
  // Then 点击清除搜索条件时不再被日期浮层拦截。
  const purchaseDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(purchaseDateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(purchaseDateCalendar).toBeHidden()
  await page.getByRole('button', { name: '清除搜索条件' }).click()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()

  // Given Supplier Metadata 未声明 views.list.quickFilters，When 打开供应商列表，Then 不应出现快速搜索控件。
  const supplierMetadataResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/metadata/supplier'))
  const supplierListResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier'))
  await page.goto('/developer/lists/supplier')
  await Promise.all([supplierMetadataResponse, supplierListResponse])
  const supplierToolbar = page.getByRole('button', { name: '新建' }).locator('xpath=ancestor::header[1]')
  await expect(supplierToolbar.locator('input, [role="combobox"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '筛选', exact: true })).toBeVisible()

  // Given 列表切换到 Pad 竖屏，When 检查顶部和底部工具栏，Then 筛选、更多、新建仍在顶部，底栏只有导出、刷新并保持单行。
  await page.setViewportSize({ width: 768, height: 900 })
  const narrowQuickSearch = page.getByTestId('list-quick-search')
  const narrowToolbar = page.getByTestId('list-toolbar-actions')
  const narrowQuickBounds = await narrowQuickSearch.boundingBox()
  const narrowToolbarBounds = await narrowToolbar.boundingBox()
  const narrowWorkspaceBounds = await page.locator('.workspace-main').boundingBox()
  expect(narrowQuickBounds).not.toBeNull()
  expect(narrowToolbarBounds).not.toBeNull()
  expect(narrowWorkspaceBounds).not.toBeNull()
  expect(Math.abs(narrowQuickBounds!.y - narrowToolbarBounds!.y)).toBeLessThan(2)
  expect(narrowQuickBounds!.x + narrowQuickBounds!.width).toBeLessThanOrEqual(narrowToolbarBounds!.x + 1)
  expect(narrowToolbarBounds!.x + narrowToolbarBounds!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width)

  const narrowTopActions = page.getByTestId('list-toolbar-actions')
  await expect(narrowTopActions.getByRole('button', { name: '筛选' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '更多' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '新建' })).toBeVisible()
  const narrowFooterActions = page.getByTestId('list-footer-actions')
  const narrowButtonBounds = await Promise.all(['导出', '刷新'].map(async label =>
    narrowFooterActions.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(narrowButtonBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < narrowButtonBounds.length; index++) {
    const firstCenter = narrowButtonBounds[0]!.y + narrowButtonBounds[0]!.height / 2
    const currentCenter = narrowButtonBounds[index]!.y + narrowButtonBounds[index]!.height / 2
    expect(Math.abs(currentCenter - firstCenter)).toBeLessThan(3)
    expect(narrowButtonBounds[index]!.x).toBeGreaterThan(narrowButtonBounds[index - 1]!.x)
  }
  expect(narrowButtonBounds[1]!.x + narrowButtonBounds[1]!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width + 1)


  // Given 供应商列表正常加载，When 服务端返回空集合，Then 显示真正的无数据状态而非无搜索结果。
  await page.setViewportSize({ width: 1280, height: 900 })
  const supplierListRoute = '**/api/v1/documents/supplier*'
  await page.route(supplierListRoute, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 }),
  }))
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: '暂无数据' })).toBeVisible()
  await expect(page.getByText('未找到匹配记录')).toHaveCount(0)
  await page.unroute(supplierListRoute)

  // Given 列表服务暂时不可用，When 加载失败，Then 显示错误状态和可执行的重试操作。
  await page.route(supplierListRoute, route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: '测试用服务暂不可用' }),
  }))
  await page.reload()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
  await page.unroute(supplierListRoute)
  const retryResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier') &&
    response.ok(),
  )
  await page.getByRole('button', { name: '重试' }).click()
  await retryResponse
  // Then 重试恢复真实 API 后应重新显示服务端记录，并清除加载错误。
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toHaveCount(0)

})

test('真实 PostgreSQL API：删除单据需版本匹配并级联删除明细', async ({ request }) => {
  // Given 独立的供应商、物料和含一条明细的采购订单，When 执行删除链路，Then 真实 PostgreSQL 数据必须遵守版本保护和明细级联规则。
  const suffix = randomUUID().replaceAll('-', '')
  const supplierResponse = await request.post(api + '/api/v1/documents/supplier', {
    data: {
      supplier_code: 'LUI-DELETE-' + suffix,
      supplier_name: 'Delete Test Supplier ' + suffix,
      status: 'Active',
    },
  })
  expect(supplierResponse.ok()).toBeTruthy()
  const supplier = await supplierResponse.json() as { id: string }

  const itemResponse = await request.post(api + '/api/v1/documents/item', {
    data: {
      item_code: 'LUI-DELETE-' + suffix,
      item_name: 'Delete Test Item ' + suffix,
      item_type: 'Raw Material',
      description: 'Document delete integration test',
    },
  })
  expect(itemResponse.ok()).toBeTruthy()
  const item = await itemResponse.json() as { id: string }

  const createResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-22',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(createResponse.ok()).toBeTruthy()
  const created = await createResponse.json() as { id: string; version: number }
  expect(created.id).toBeTruthy()

  // Then 真实数据库中确实存在一条子表明细，为后续验证数据库 ON DELETE CASCADE 提供前置条件。
  const getCreated = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(getCreated.ok()).toBeTruthy()
  const original = await getCreated.json() as {
    version: number
    supplier: string
    currency: string
    items: Array<{ id: string; item: string; unit: string; quantity: number; unit_price: number }>
  }
  expect(original.items).toHaveLength(1)
  expect(original.items[0]?.id).toBeTruthy()

  // Given 单据已更新到新版本，When 客户端仍使用旧版本删除，Then Runtime / PostgreSQL 必须拒绝并保留父单据及明细。
  const updateResponse = await request.put(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: {
      version: original.version,
      supplier: original.supplier,
      currency: original.currency,
      order_date: '2026-12-23',
      items: [{
        id: original.items[0]!.id,
        item: original.items[0]!.item,
        unit: original.items[0]!.unit,
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(updateResponse.ok()).toBeTruthy()
  const updated = await updateResponse.json() as { version: number }
  expect(updated.version).toBe(original.version + 1)

  const staleDelete = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: original.version },
  })
  expect(staleDelete.status()).toBe(409)
  const conflict = await staleDelete.json() as { code: string }
  expect(conflict.code).toBe('VERSION_CONFLICT')
  const retainedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(retainedResponse.ok()).toBeTruthy()
  const retained = await retainedResponse.json() as { version: number; items: unknown[] }
  expect(retained.version).toBe(updated.version)
  expect(retained.items).toHaveLength(1)

  // When 使用最新版本删除，Then DocumentRoutes 返回 204，且父记录删除成功（数据库外键负责级联删除子表明细）。
  const deleteResponse = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: updated.version },
  })
  expect(deleteResponse.status()).toBe(204)
  const deletedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(deletedResponse.status()).toBe(404)
})


test('通用档案表单仅保留标题，不重复显示顶部编号和状态', async ({ page, request }) => {
  const suffix = randomUUID().replaceAll('-', '')
  const supplierCode = 'UI-HEADER-' + suffix
  const supplierName = 'Header Test Supplier ' + suffix

  // Given 创建一条包含编号和状态的供应商档案。
  const response = await request.post(api + '/api/v1/documents/supplier', {
    data: { supplier_code: supplierCode, supplier_name: supplierName, status: 'Active' },
  })
  expect(response.ok()).toBeTruthy()
  const supplier = await response.json() as { id: string }

  // When 打开不使用 columns 分组的供应商通用表单。
  await page.goto('/developer/documents/supplier/' + supplier.id)
  const form = page.getByTestId('document-form')
  // Then 表单不再额外重复显示 DocType 名称；统一使用基本信息分组标题和右侧编辑操作。
  await expect(form.getByRole('heading', { level: 1 })).toHaveCount(0)
  await expect(form.getByRole('heading', { level: 2, name: '基本信息' })).toBeVisible()
  await expect(form.getByTestId('document-edit')).toBeVisible()
  await expect(form.getByRole('combobox', { name: '状态' })).toBeVisible()
  await expect(form.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
})
))
    await supplierTab.close()
  }
  const [supplierReadonlyStyle, contactReadonlyStyle] = await Promise.all([
    supplierInput.evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
    page.getByLabel('联系人', { exact: true }).evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
  ])
  expect(supplierReadonlyStyle).toEqual(contactReadonlyStyle)
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  // Given 已保存单据处于只读模式，When 查看日期和关联控件，Then 不显示清除或日历入口。
  await expect(page.getByRole('button', { name: '清除日期' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '清除关联' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开采购日期日历' })).toHaveCount(0)
  await expect(page.getByLabel('联系人', { exact: true })).toHaveValue('采购联系人甲')
  await expect(page.getByLabel('采购员', { exact: true })).toHaveValue('采购员甲')
  await expect(page.getByLabel('付款条件', { exact: true })).toHaveValue('月结 30 天')
  const reloadedStatus = page.getByRole('combobox', { name: '状态' })
  await expect(reloadedStatus).toBeVisible()
  await expect(reloadedStatus).toContainText('未审核')
  await expect(reloadedStatus).toBeDisabled()
  await expect(reloadedStatus.locator('svg')).toHaveCount(0)
  await supplierInput.click()
  await expect(page).toHaveURL(new RegExp('/developer/documents/Supplier/' + supplier.id))
  await expect(page.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
  await page.goBack()
  await expect(supplierInput).toHaveRole('link')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await page.getByTestId('form-more-toggle').click()
  await expect(page.getByLabel('交易方式', { exact: true })).toHaveValue('FOB')
  await expect(page.getByLabel('目的地', { exact: true })).toHaveValue('上海')
  await expect(page.getByLabel('目的港', { exact: true })).toHaveValue('上海港')
  await expect(page.getByLabel('承运人', { exact: true })).toHaveValue('测试承运商')
  await expect(page.getByLabel('供应商订单号', { exact: true })).toHaveValue('SUP-SO-001')
  await expect(page.getByLabel('采购组', { exact: true })).toHaveValue('机械采购组')
  await expect(page.getByLabel('申请人', { exact: true })).toHaveValue('申请人甲')
  await expect(page.getByLabel('汇率', { exact: true })).toHaveValue('7.125')
  await expect(page.getByLabel('语言', { exact: true })).toHaveValue('中文')
  await expect(page.getByLabel('合同日期', { exact: true })).toHaveValue('2026-11-30')
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('测试采购订单备注')

  // Given 采购订单处于编辑模式，When 修改备注并保存，Then 保存后恢复只读状态，不再出现编辑取消操作。
  await page.getByTestId('document-edit').click()
  await expect(page.getByLabel('联系人', { exact: true })).toBeEnabled()
  await expect(supplierInput).toHaveAttribute('role', 'combobox')
  await expect(supplierInput).not.toHaveAttribute('readonly', '')
  // Given 用户重新进入编辑模式，When 检查字段清除入口，Then 有值的可编辑关联和日期字段显示统一清除操作。
  await expect(basicInfoGrid.getByRole('button', { name: '清除关联' })).toHaveCount(2)
  await expect(basicInfoGrid.getByRole('button', { name: '清除日期' })).toHaveCount(2)
  await page.getByLabel('备注', { exact: true }).fill('编辑模式保存的备注')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await expect(page.getByTestId('document-save')).toHaveText('保存')
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await expect(page.getByLabel('联系人', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('编辑模式保存的备注')
  await expect(page.getByLabel('备注', { exact: true })).toBeDisabled()
  await expect(page.getByTestId('document-cancel-edit')).toHaveCount(0)


  // Given 列表中需要至少两页数据，When 准备独立供应商的订单，Then 分页查询可以覆盖第二页。
  for (let index = 0; index < 21; index++) {
    const pageSupplierResponse = await request.post(api + '/api/v1/documents/supplier', {
      data: {
        supplier_code: 'LUI-PAGE-' + suffix + '-' + index,
        supplier_name: 'List Page Supplier ' + suffix + '-' + index,
        status: 'Active',
      },
    })
    expect(pageSupplierResponse.ok()).toBeTruthy()
    const pageSupplier = await pageSupplierResponse.json() as { id: string }
    const pageOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
      data: {
        supplier: pageSupplier.id,
        currency: '00000000-0000-0000-0000-000000000102',
        order_date: '2026-12-01',
        items: [{
          item: item.id,
          unit: '00000000-0000-0000-0000-000000000104',
          quantity: 1,
          unit_price: 10,
        }],
      },
    })
    expect(pageOrderResponse.ok()).toBeTruthy()
  }

  // Given 列表已有超过一页的记录，When 进入第二页，Then 页码和数据均由服务端分页返回。
  const observedListRequests: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/documents/purchase_order')) observedListRequests.push(request.url())
  })
  const initialListResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('filters') === null
  })
  await page.goto('/developer/lists/purchase_order')
  await initialListResponse
  // Given 列表已完成 Metadata 和首屏数据加载，When Metadata 配置的快速搜索字段显示，Then 各字段独立呈现。
  await expect(page.getByRole('combobox', { name: '供应商' })).toBeVisible()
  await expect(page.locator('input[aria-label="采购日期"]')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '状态', exact: true })).toBeVisible()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()
  // Given 采购订单列表首屏已加载，When 检查表格左侧结构，Then 行号固定在复选框之前。
  await expect(page.locator('thead th').first()).toHaveText('#')
  await expect(page.locator('thead th').nth(1).getByRole('checkbox')).toBeVisible()
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('1')

  // Given 真实 API 列表已渲染采购订单数据，When 检查数值对齐、自定义 renderer 和滚动区域。
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toHaveClass(/text-right/)
  const supplierLink = page.locator('td[data-column-id="supplier"] button').first()
  await expect(supplierLink).toBeVisible()
  // Given 采购订单列表有真实数据，When 点击当前行的供应商 Link，Then 打开对应供应商档案。
  await supplierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/Supplier/')
  await expect(page.getByLabel('供应商名称', { exact: true })).toBeVisible()
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  const supplierTab = workspaceTabs.locator('.workspace-tab[aria-current="page"]')
  await expect(supplierTab).toBeVisible()
  await expect(supplierTab).toContainText('供应商 · ')
  expect(await supplierTab.innerText()).not.toContain('属性')

  // Given 供应商档案已打开，When 浏览器返回，Then 原采购订单列表仍可继续操作。
  await page.goBack()
  await expect(page.locator('td[data-column-id="supplier"] button').first()).toBeVisible()

  // Given 采购订单列表有真实数据，When 用户勾选第一条订单，Then 已选数量与当前行复选框同步。
  const listPaginationBeforeSwitch = page.getByTestId('list-pagination')
  const selectedBeforeTabSwitch = page.getByRole('checkbox', { name: '选择第 1 行' })
  await selectedBeforeTabSwitch.check()
  await expect(listPaginationBeforeSwitch).toContainText('已选 1 条')

  // Given 采购订单列表有真实数据，When 点击采购订单业务编号，Then 打开当前采购订单；日期等普通字段不导航。
  const identifierLink = page.locator('td[data-column-id="purchase_order_no"] button').first()
  await expect(identifierLink).toBeVisible()
  const visibleOrderNumber = (await identifierLink.innerText()).trim()
  await expect(page.locator('td[data-column-id="order_date"] button')).toHaveCount(0)
  await identifierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/purchase_order/')
  await expect(page.getByLabel('采购订单编号', { exact: true })).toHaveValue(visibleOrderNumber)
  const purchaseOrderTab = page.getByRole('navigation', { name: '工作区标签' })
    .locator('.workspace-tab-item').filter({ hasText: visibleOrderNumber }).locator('.workspace-tab')
  await expect(purchaseOrderTab).toHaveText(`${visibleOrderNumber}属性`)

  // Given 当前采购订单已打开且列表之前勾选了一条记录，When 用户在工作区标签栏切回采购订单列表。
  const purchaseListTab = workspaceTabs.getByRole('button', { name: '采购订单', exact: true })
  await expect(purchaseListTab).toBeVisible()
  const firstListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/developer/lists/purchase_order')
  await firstListReloadAfterTabSwitch
  await expect(page.locator('td[data-column-id="purchase_order_no"] button').first()).toBeVisible()

  // Then 相同业务记录仍保持勾选，分页摘要仍显示一条已选记录，而不是因重新请求同一页被清空。
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  // When 再次切到单据标签并切回列表，Then 选择状态仍然跟随记录 ID 稳定恢复。
  await purchaseOrderTab.click()
  await expect(page.getByTestId('document-form')).toBeVisible()
  const secondListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await secondListReloadAfterTabSwitch
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  const liveGridRegion = page.getByTestId('data-grid-scroll-region')
  await expect(liveGridRegion).toBeVisible()
  await expect(liveGridRegion.locator('thead th').first()).toHaveCSS('position', 'sticky')

  // Given 桌面或 Pad 触屏设备，When 检查列宽手柄的真实命中区域。
  const liveResizeHandle = page.locator('.column-resize-handle').first()
  await expect(liveResizeHandle).toBeVisible()
  const isCoarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  await expect(liveResizeHandle).toHaveCSS('width', isCoarsePointer ? '40px' : '12px')
  // Given Pad 没有稳定 Hover 状态，When 显示列宽调整手柄，Then 触屏设备仍应看到可操作的视觉分隔线。
  const resizeIndicatorOpacity = await liveResizeHandle.evaluate(element => getComputedStyle(element, '::after').opacity)
  expect(resizeIndicatorOpacity).toBe(isCoarsePointer ? '1' : '0')
  const originalColumnWidth = Number(await liveResizeHandle.getAttribute('aria-valuenow'))
  await liveResizeHandle.focus()
  await page.keyboard.press('ArrowRight')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth + 16))
  await page.keyboard.press('ArrowLeft')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth))

  // Given 桌面列表有三项 Metadata 快速搜索，When 切换到 Pad 竖屏宽度，Then 仅快速筛选区换行，右侧筛选入口固定在顶端。
  const desktopViewport = page.viewportSize()
  if (!desktopViewport) throw new Error('浏览器视口尺寸不可用')
  await page.setViewportSize({ width: 768, height: 1024 })
  if (isCoarsePointer) {
    // Then Pad 竖屏下表格仍保留业务列宽，通过横向滚动访问最右侧关键字段。
    const padGridDimensions = await liveGridRegion.evaluate(element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }))
    expect(padGridDimensions.scrollWidth).toBeGreaterThan(padGridDimensions.clientWidth)
    await liveGridRegion.evaluate(element => { element.scrollLeft = element.scrollWidth })
    await expect.poll(() => liveGridRegion.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await expect(page.locator('td[data-column-id="total_amount"]').first()).toBeInViewport()
  }
  const quickSearchRegion = page.getByTestId('list-quick-search')
  const toolbarRegion = page.getByTestId('list-toolbar-actions')
  await expect(quickSearchRegion).toBeVisible()
  await expect(toolbarRegion).toBeVisible()
  // Then 快速搜索只使用 placeholder 与 aria 名称，不额外渲染可见字段标签。
  await expect(quickSearchRegion.locator('label')).toHaveCount(0)
  const padSearchBounds = await quickSearchRegion.boundingBox()
  const padToolbarBounds = await toolbarRegion.boundingBox()
  const padQuickFields = await Promise.all([
    page.getByRole('combobox', { name: '供应商' }).boundingBox().then(bounds => ({ label: '供应商', bounds })),
    page.locator('input[aria-label="采购日期"]').locator('..').boundingBox().then(bounds => ({ label: '采购日期', bounds })),
    quickSearchRegion.getByRole('combobox', { name: '状态', exact: true }).boundingBox().then(bounds => ({ label: '状态', bounds })),
  ])
  console.log('[Pad quick-search field bounds]', JSON.stringify(padQuickFields))
  expect(padSearchBounds).not.toBeNull()
  expect(padToolbarBounds).not.toBeNull()
  expect(Math.abs(padToolbarBounds!.y - padSearchBounds!.y)).toBeLessThan(2)
  expect(padSearchBounds!.x + padSearchBounds!.width).toBeLessThanOrEqual(padToolbarBounds!.x + 1)
  expect(padToolbarBounds!.x + padToolbarBounds!.width).toBeLessThanOrEqual(768)
  for (const field of padQuickFields) {
    expect(field.bounds, field.label + ' 快速搜索控件').not.toBeNull()
    expect(field.bounds!.width, field.label + ' 快速搜索控件宽度').toBeGreaterThanOrEqual(140)
    expect(field.bounds!.x, field.label + ' 快速搜索控件左边界').toBeGreaterThanOrEqual(0)
    expect(field.bounds!.x + field.bounds!.width, field.label + ' 快速搜索控件右边界').toBeLessThanOrEqual(768)
  }
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list-pad-portrait.png', fullPage: true })

  // Given Pad 竖屏列表表格存在横向溢出，When 用户聚焦滚动区域，Then 可通过键盘访问并看到滚动提示。
  const gridRegion = page.getByRole('region', { name: '数据表格，可横向滚动查看全部字段' })
  await expect(gridRegion).toBeVisible()
  await expect(gridRegion).toHaveAttribute('tabindex', '0')
  await expect.poll(() => gridRegion.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  // Given 前面的触屏命中测试可能已滚动到表格右侧，When 验证初始提示，Then 先回到最左侧确保提示状态一致。
  await gridRegion.evaluate(element => { element.scrollLeft = 0 })
  await expect.poll(() => gridRegion.evaluate(element => element.scrollLeft)).toBe(0)
  await expect(page.getByText('可横向滚动查看全部字段')).toBeVisible()
  await gridRegion.focus()
  await expect(gridRegion).toBeFocused()

  // When 用户滚动到表格最右侧，Then 固定选择列仍贴合滚动区域左边缘，滚动提示同步告知可向左返回。
  const gridBounds = await gridRegion.boundingBox()
  expect(gridBounds).not.toBeNull()
  await gridRegion.hover()
  const initialHorizontalScroll = await gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
  })
  expect(initialHorizontalScroll.max).toBeGreaterThan(0)
  // 将指针固定在冻结行号单元格；普通文本单元格可能触发 Tooltip 并截获后续滚轮事件。
  const wheelTarget = gridRegion.locator('tbody tr').first().locator('td').first()
  // 发送多次真实水平滚轮输入；个别输入可能被浏览器合并或忽略，不以单次滚动是否推进作为失败条件。
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const currentScroll = await gridRegion.evaluate(element => {
      const style = getComputedStyle(element)
      const scrollportWidth = element.offsetWidth -
        (Number.parseFloat(style.borderLeftWidth) || 0) -
        (Number.parseFloat(style.borderRightWidth) || 0)
      return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
    })
    if (currentScroll.left >= currentScroll.max - 1) break
    await wheelTarget.hover()
    await page.mouse.wheel(1200, 0)
    await page.waitForTimeout(100)
  }
  // 最终仍必须真实抵达滚动容器右边界；不以 scrollLeft > 0 代替最右端验收。
  await expect.poll(() => gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return element.scrollLeft + scrollportWidth >= element.scrollWidth - 1
  }), { interval: 50, timeout: 5_000 }).toBe(true)
  const selectionCellBounds = await gridRegion.locator('tbody tr').first().locator('td').first().boundingBox()
  expect(selectionCellBounds).not.toBeNull()
  expect(Math.abs(selectionCellBounds!.x - gridBounds!.x - 1)).toBeLessThan(3)
  await expect.poll(() => page.getByText('已到最右侧，可向左滚动查看').count()).toBe(1)
  // Then 最右侧业务字段必须实际进入视口，而不是仅有非零滚动偏移。
  await expect(page.locator('th[data-column-id="total_amount"]').first()).toBeInViewport()

  await page.setViewportSize(desktopViewport)

  // Given 采购订单列表已加载，When 核对控件与表格尺寸，Then 实际渲染高度必须与共享 Design Tokens 一致。
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  // Given 采购订单包含日期和金额字段，When 列表渲染，Then 日期居中、金额右对齐且数字等宽。
  const orderDateCell = page.locator('td[data-column-id="order_date"]').first()
  const totalAmountCell = page.locator('td[data-column-id="total_amount"]').first()
  await expect(page.locator('th[data-column-id="order_date"]')).toHaveClass(/text-center/)
  await expect(orderDateCell).toHaveClass(/text-center/)
  await expect(page.locator('th[data-column-id="total_amount"]')).toHaveClass(/text-right/)
  await expect(totalAmountCell).toHaveClass(/text-right/)
  expect(await orderDateCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  expect(await totalAmountCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  const renderedHeights = await page.evaluate(() => ({
    input: getComputedStyle(document.querySelector('input[aria-label="采购日期"]')!).height,
    smallButton: getComputedStyle(document.querySelector('.ztx-button')!).height,
    filterButton: getComputedStyle(document.querySelector('button[aria-label="筛选"]')!).height,
    refreshButton: getComputedStyle(document.querySelector('button[aria-label="刷新"]')!).height,
    tableHeader: getComputedStyle(document.querySelector('thead tr')!).height,
    tableRow: Number.parseFloat(getComputedStyle(document.querySelector('tbody tr')!).height),
  }))
  const { tableRow, ...exactHeights } = renderedHeights
  // Pad 触屏设备采用 40px 触控目标；桌面端保持紧凑尺寸。
  expect(exactHeights).toMatchObject(isCoarsePointer ? {
    input: '40px',
    smallButton: '40px',
    filterButton: '40px',
    refreshButton: '40px',
  } : {
    input: '32px',
    smallButton: '28px',
    filterButton: '30px',
    refreshButton: '32px',
  })
  // DataGrid 在 coarse-pointer 下使用 40px 表头 / 行高；桌面保持 36px / 32px，边框与设备像素比允许 1px 误差。
  const expectedGridHeader = isCoarsePointer ? 40 : 36
  const expectedGridRow = isCoarsePointer ? 40 : 32
  expect(Math.abs(Number.parseFloat(exactHeights.tableHeader) - expectedGridHeader)).toBeLessThanOrEqual(1)
  expect(Math.abs(tableRow - expectedGridRow)).toBeLessThanOrEqual(1)
  // 通过日期快速搜索验证 21 条记录分页，条件必须作为结构化 filters 发送到服务端。
  const dateQuickInput = page.locator('input[aria-label="采购日期"]')
  await expect(dateQuickInput).toHaveAttribute('placeholder', '采购日期')
  // Given 快速搜索日期控件已显示，When 聚焦输入框，Then 必须使用 ZTX 主题焦点样式而非浏览器默认黑色轮廓。
  await expectSoftDatePickerFocus(page, dateQuickInput)
  await dateQuickInput.blur()
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await dateQuickInput.focus()
  await dateQuickInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })
  await dateQuickInput.blur()
  // Given 日期快速搜索为空，When 用户输入日期并按 Enter，Then 浏览器应真实发出结构化服务端查询请求。
  const dateFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  const dateFilterResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  // Given 日期快速搜索控件已显示，When 用户输入日期并按 Enter，Then 通过公开 v-model 事件立即触发服务端查询。
  await dateQuickInput.fill('2026-12-01')
  await dateQuickInput.press('Enter')
  const observedDateRequest = await dateFilterRequest
  const dateQuery = new URL(observedDateRequest.url()).searchParams
  expect(dateQuery.get('filters')).toContain('"field":"order_date"')
  expect(dateQuery.get('filters')).toContain('"value":"2026-12-01"')
  const dateFilterResponse = await dateFilterResponsePromise
  const dateFilterResult = await dateFilterResponse.json() as { total: number }
  // Given Playwright 失败重试可能保留上一次已提交的数据，When 按本测试日期查询，Then 至少应命中本轮创建的 21 张订单，并以 API 总数核对界面分页信息。
  expect(dateFilterResult.total, '日期筛选至少应命中本轮创建的 21 张订单').toBeGreaterThanOrEqual(21)
  await expect(page.getByTestId('list-pagination')).toContainText(dateFilterResult.total + ' 条记录')

  // Given 日期快速搜索已应用，When 清空单个字段，Then 应立即发送不含该字段的查询并回到第一页。
  const clearedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('page') === '1'
  })
  await dateQuickInput.fill('')
  await clearedDateResponse

  // Given 日期快速搜索已清空，When 输入值后不按 Enter，Then 防抖到期后仍应自动发起服务端查询。
  const debouncedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"order_date"') &&
      filters.includes('"value":"2026-12-01"')
  })
  await dateQuickInput.fill('2026-12-01')
  await debouncedDateResponse
  console.log('Observed purchase-order list requests:', observedListRequests)
  const pagination = page.getByRole('navigation', { name: '列表分页' })
  await expect(pagination).toBeVisible()
  await expect(pagination).toContainText(dateFilterResult.total + ' 条记录')
  // Given 当前页有可选记录，When 勾选一行，Then 分页摘要和导出菜单显示相同的已选数量。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await expect(pagination).toContainText('已选 1 条')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /导出已选记录（1）/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '第 2 页' })).toBeVisible()
  const pageTwoResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/documents/purchase_order?') && response.url().includes('page=2'))
  await page.getByRole('button', { name: '第 2 页' }).click()
  await pageTwoResponse
  await expect(pagination).toContainText('已选 0 条')
  await expect(page.getByRole('button', { name: '第 2 页' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')
  await expect(page.getByRole('row')).toHaveCount(Math.min(20, dateFilterResult.total - 20) + 1)

  // Given 用户位于筛选结果第 2 页，When 导出全部查询结果，Then 使用 pageSize=0 请求完整结果且不改变当前分页。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const allQueryExportMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allQueryExportMenu).toBeVisible()
  const allQueryExportResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"') &&
      (url.searchParams.get('filters') ?? '').includes('"value":"2026-12-01"')
  })
  const allQueryExportDownloadPromise = page.waitForEvent('download')
  await allQueryExportMenu.click()
  const allQueryExportResponse = await allQueryExportResponsePromise
  expect(allQueryExportResponse.ok()).toBeTruthy()
  const allQueryExportData = await allQueryExportResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allQueryExportData.pageSize).toBe(0)
  expect(allQueryExportData.total).toBe(dateFilterResult.total)
  expect(allQueryExportData.items).toHaveLength(dateFilterResult.total)
  const allQueryExportDownload = await allQueryExportDownloadPromise
  expect(allQueryExportDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const allQueryExportXlsx = await readFile((await allQueryExportDownload.path())!)
  const allQueryExportWorkbook = allQueryExportXlsx.toString('utf8')
  expect(allQueryExportXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(allQueryExportWorkbook.match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)
  await expect(pagination).toContainText(`第 2 / ${Math.ceil(dateFilterResult.total / 20)} 页`)
  await expect(page.locator('tbody tr')).toHaveCount(Math.min(20, dateFilterResult.total - 20))
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')

  // Given 日期筛选结果进入第 2 页，When 从每页条数下拉框选择“全部”，Then PostgreSQL API 返回全部匹配记录。
  const pageSizeSelect = pagination.getByRole('combobox', { name: '每页条数' })
  await expect(pageSizeSelect).toHaveText('20/页')
  const allRowsResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"')
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '全部', exact: true }).click()
  const allRowsResponse = await allRowsResponsePromise
  const allRowsResult = await allRowsResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allRowsResult.pageSize).toBe(0)
  expect(allRowsResult.total).toBe(dateFilterResult.total)
  expect(allRowsResult.items).toHaveLength(dateFilterResult.total)
  await expect(pagination).toContainText('第 1 / 1 页')
  // Then 无本地分页的 DataGrid 必须把服务端返回的所有匹配记录全部渲染出来。
  await expect(page.locator('tbody tr')).toHaveCount(dateFilterResult.total)

  // Then 分页本身已切换为“全部”时，不重复展示“导出当前页”，但保留全部查询结果入口。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toHaveCount(0)
  const allLoadedRowsMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allLoadedRowsMenu).toBeVisible()
  // Given 分页器已加载全部结果，When 导出全部查询结果，Then 直接复用页面数据，不重复请求 pageSize=0。
  const redundantAllExportRequests: string[] = []
  const captureRedundantAllExportRequest = (request: import('@playwright/test').Request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('pageSize') === '0') {
      redundantAllExportRequests.push(request.url())
    }
  }
  page.on('request', captureRedundantAllExportRequest)
  const loadedRowsDownloadPromise = page.waitForEvent('download')
  await allLoadedRowsMenu.click()
  const loadedRowsDownload = await loadedRowsDownloadPromise
  page.off('request', captureRedundantAllExportRequest)
  expect(redundantAllExportRequests).toHaveLength(0)
  expect(loadedRowsDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const loadedRowsXlsx = await readFile((await loadedRowsDownload.path())!)
  expect(loadedRowsXlsx.toString('utf8').match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)

  // Given 全部记录已验证，When 恢复每页 20 条并回到第 2 页，Then 后续刷新测试仍保持原有场景。
  const restorePageSizeResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '20'
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '20/页', exact: true }).click()
  await restorePageSizeResponse
  const restoredPageTwoResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2'
  })
  await page.getByRole('button', { name: '第 2 页' }).click()
  await restoredPageTwoResponse

  // Given 分页区已显示，When 检查桌面与 Pad 实际布局，Then 页码按钮符合设备触控尺寸。
  const paginationBounds = await pagination.boundingBox()
  const pageNumberBounds = await page.getByRole('button', { name: '第 2 页' }).boundingBox()
  expect(paginationBounds).not.toBeNull()
  expect(pageNumberBounds).not.toBeNull()
  if (isCoarsePointer) {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(40)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(40)
  } else {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(32)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(32)
  }

  // Given 快速搜索与原有顶部操作同时呈现，When 检查顶部工具栏，Then 筛选、更多、新建仍在右侧，快速筛选区可独立换行。
  const searchBounds = await page.locator('input[aria-label="采购日期"]').boundingBox()
  const quickSearchBounds = await page.getByTestId('list-quick-search').boundingBox()
  const toolbarBounds = await page.getByTestId('list-toolbar-actions').boundingBox()
  const filterBounds = await page.getByRole('button', { name: '筛选', exact: true }).boundingBox()
  expect(searchBounds).not.toBeNull()
  expect(quickSearchBounds).not.toBeNull()
  expect(toolbarBounds).not.toBeNull()
  expect(filterBounds).not.toBeNull()
  const isPadViewport = await page.evaluate(() => window.innerWidth <= 1200)
  if (isPadViewport) {
    expect(Math.abs(toolbarBounds!.y - quickSearchBounds!.y)).toBeLessThan(2)
    expect(quickSearchBounds!.x + quickSearchBounds!.width).toBeLessThanOrEqual(toolbarBounds!.x + 1)
    const workspaceBounds = await page.locator('.workspace-main').boundingBox()
    expect(workspaceBounds).not.toBeNull()
    expect(toolbarBounds!.x + toolbarBounds!.width).toBeLessThanOrEqual(workspaceBounds!.x + workspaceBounds!.width)
  } else {
    expect(Math.abs(
      (searchBounds!.y + searchBounds!.height / 2) - (filterBounds!.y + filterBounds!.height / 2),
    )).toBeLessThan(3)
    expect(filterBounds!.x).toBeGreaterThan(searchBounds!.x)
  }

  // Given 顶部原有操作与列表底栏操作均已呈现，When 检查按钮位置，Then 筛选、更多、新建留在顶部，只有导出、刷新位于底栏。
  const topActionGroup = page.getByTestId('list-toolbar-actions')
  const topActionBounds = await Promise.all(['筛选', '更多', '新建'].map(async label =>
    topActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(topActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < topActionBounds.length; index++) {
    expect(Math.abs(
      (topActionBounds[index]!.y + topActionBounds[index]!.height / 2) -
        (topActionBounds[0]!.y + topActionBounds[0]!.height / 2),
    )).toBeLessThan(3)
    expect(topActionBounds[index]!.x).toBeGreaterThan(topActionBounds[index - 1]!.x)
  }

  const footerActionGroup = page.getByTestId('list-footer-actions')
  const footerActionBounds = await Promise.all(['导出', '刷新'].map(async label =>
    footerActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(footerActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < footerActionBounds.length; index++) {
    expect(Math.abs(
      (footerActionBounds[index]!.y + footerActionBounds[index]!.height / 2) -
        (footerActionBounds[0]!.y + footerActionBounds[0]!.height / 2),
    )).toBeLessThan(2)
    expect(footerActionBounds[index]!.height).toBe(footerActionBounds[0]!.height)
    expect(footerActionBounds[index]!.x).toBeGreaterThan(footerActionBounds[index - 1]!.x)
  }
  const pagerBounds = await pagination.boundingBox()
  expect(pagerBounds).not.toBeNull()
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeGreaterThanOrEqual(0)
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeLessThanOrEqual(12)
  const sharedBounds = await Promise.all([
    page.getByRole('button', { name: '上一页' }).boundingBox(),
    page.getByRole('combobox', { name: '每页条数' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '导出' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).boundingBox(),
  ])
  expect(sharedBounds.every(Boolean)).toBe(true)
  const heights = sharedBounds.map(bounds => bounds!.height)
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
  const centers = sharedBounds.map(bounds => bounds!.y + bounds!.height / 2)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2)
  const icons = await Promise.all([
    footerActionGroup.getByRole('button', { name: '导出' }).locator('svg').boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).locator('svg').boundingBox(),
  ])
  expect(icons.every(Boolean)).toBe(true)
  expect(Math.abs(icons[0]!.width - icons[1]!.width)).toBeLessThan(1)
  expect(Math.abs(icons[0]!.height - icons[1]!.height)).toBeLessThan(1)
  await expect(footerActionGroup.getByRole('button', { name: '更多' })).toHaveCount(0)
  await expect(footerActionGroup.getByRole('button', { name: '新建' })).toHaveCount(0)
  // Given 导出入口可用，When 打开导出菜单，Then 只有统一入口并显示当前页导出动作。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Given 更多菜单打开，When 查看辅助动作，Then 刷新不在更多菜单中。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /刷新/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Given 当前位于第 2 页，When 点击独立刷新按钮，Then 保留页码和快速搜索条件；Escape 已关闭菜单，无需点击页面中央以免误触表格行。
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeVisible()
  const refreshResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2' &&
      (url.searchParams.get('filters') ?? '').includes('2026-12-01')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshResponse
  // Given 快速搜索输入使用 ZTX 统一输入控件，When 聚焦，Then 使用主题色边框和柔和焦点环，不出现浏览器默认黑色轮廓。
  const quickDateInput = page.locator('input[aria-label="采购日期"]')
  await expect(quickDateInput).toHaveAttribute('placeholder', '采购日期')
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await expectSoftDatePickerFocus(page, quickDateInput)
  await quickDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })

  // Given 用户选择供应商，When 提交 Link 快速搜索，Then 服务端查询使用关联记录 ID。
  await page.locator('input[aria-label="采购日期"]').fill('')
  const initialSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') && url.searchParams.get('q') === supplierName
  })
  const supplierFocusInput = page.getByRole('combobox', { name: '供应商' })
  await supplierFocusInput.fill(supplierName)
  await expectSoftLinkSelectFocus(supplierFocusInput)
  const linkFocusViewport = page.viewportSize()
  await supplierFocusInput.screenshot({
    path: `artifacts/frontend-visual-captures/link-select-focused-${linkFocusViewport?.width ?? 'unknown'}x${linkFocusViewport?.height ?? 'unknown'}.png`,
  })
  expect((await initialSupplierSearchResponse).ok()).toBeTruthy()
  const linkOptions = page.getByRole('listbox', { name: '关联选项' })
  await expect(linkOptions).toBeVisible()
  const linkOverlayStyle = await linkOptions.evaluate(element => ({
    position: getComputedStyle(element).position,
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(linkOverlayStyle.position).toBe('fixed')
  expect(linkOverlayStyle.zIndex).toBeGreaterThan(10)
  // Then 子级关联候选浮层也必须完整处于视口内，不能被页面边缘或滚动容器裁切。
  const linkOptionsBounds = await linkOptions.boundingBox()
  const linkViewport = page.viewportSize()
  expect(linkOptionsBounds).not.toBeNull()
  expect(linkOptionsBounds!.x).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.y).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.x + linkOptionsBounds!.width).toBeLessThanOrEqual(linkViewport!.width)
  expect(linkOptionsBounds!.y + linkOptionsBounds!.height).toBeLessThanOrEqual(linkViewport!.height)
  await page.getByRole('option', { name: supplierName }).click()
  const supplierFilterResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('combobox', { name: '供应商' }).press('Enter')
  await supplierFilterResponse
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')

  // Given 供应商 Link 快速搜索已生效，When 同时输入采购日期，Then 两个 Metadata 快速搜索条件以 AND 组合发送给服务端。
  const multiFieldResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"order_date"') && filters.includes('"value":"2026-12-02"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('2026-12-02')
  const multiFieldResult = await (await multiFieldResponse).json() as { total: number }
  expect(multiFieldResult.total).toBe(1)
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  // Given 两字段 AND 查询已验证，When 清空日期字段，Then 后续高级筛选仅保留供应商快速搜索条件。
  const dateClearedResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      !filters.includes('"field":"order_date"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('')
  await dateClearedResponse

  // Given 快速搜索已定位目标供应商，When 再创建同一供应商的另一张日期不同的订单，Then 复杂条件可以区分 AND 与 OR。
  const secondOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-03',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(secondOrderResponse.ok()).toBeTruthy()

  // Given 同一供应商有两张日期不同的订单，When 构建嵌套 AND/OR 条件，Then 只命中满足两个 AND 条件的目标订单。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const filterDialog = page.locator('[role="dialog"][aria-label="筛选条件"]')
  await expect(filterDialog).toBeVisible()
  // Given 初次打开普通筛选面板，When 查看默认内容，Then 直接展示字段、操作符和值控件（文本值或日期值）。
  await expect(page.getByLabel('筛选字段')).toBeVisible()
  await expect(page.getByLabel('筛选操作符')).toBeVisible()
  await expect(page.locator('[aria-label="筛选值"], [aria-label="筛选日期"]').first()).toBeVisible()
  // Given 基础筛选面板已打开，When 保存视觉证据，Then 可直接检查默认紧凑布局与按钮锚点。
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-basic.png', fullPage: true })
  const dialogBounds = await filterDialog.boundingBox()
  expect(dialogBounds).not.toBeNull()
  expect(dialogBounds!.width).toBeLessThanOrEqual(500)
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.y).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const filterOverlayStyle = await filterDialog.evaluate(element => ({
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(filterOverlayStyle.zIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(filterDialog).not.toBeVisible()
  // Given 筛选面板已关闭，When 重新打开后点击面板外的列表页脚，Then 面板应因外部交互关闭。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await page.locator('footer').first().click({ position: { x: 8, y: 8 } })
  await expect(filterDialog).not.toBeVisible()
  // Given 用户再次打开筛选面板，When 继续编辑高级条件，Then 面板状态应可正常恢复。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await expect(page.getByRole('button', { name: '+ 添加条件组' })).toHaveCount(0)
  await page.getByRole('button', { name: '高级条件' }).click()
  // Given 用户展开高级条件，When 保存视觉证据，Then 可检查 AND/OR 条件组的实际布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  await page.getByTestId('add-root-filter-group').click()
  // Given 默认条件行仍为空，When 转入嵌套条件组验证，Then 删除未填写的占位条件，避免它影响实际查询。
  await page.getByRole('button', { name: '删除条件' }).first().click()
  const nestedGroups = page.getByRole('group', { name: '嵌套筛选条件组' })
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '关闭')
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 1, '供应商')
  await chooseZSelect(page, '筛选操作符', 1, '等于')
  // Given 第二个嵌套条件是 Supplier Link，When 输入供应商名称，Then 只定位该组内真实的 Link combobox，避免与普通枚举 ZSelect 的同名可访问标签混淆。
  const advancedSupplierInput = nestedGroups.nth(0).locator('input[role="combobox"][aria-label="筛选值"]')
  await expect(advancedSupplierInput).toBeVisible()
  const advancedSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await advancedSupplierInput.fill(supplierName)
  await expect(advancedSupplierInput).toHaveValue(supplierName)
  expect((await advancedSupplierSearchResponse).ok()).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  await page.getByRole('option', { name: supplierName }).click()
  // 关联选项位于 body Teleport 中，但选择后不能关闭外层筛选面板。
  await expect(filterDialog).toBeVisible()
  await expect(page.getByTestId('add-root-filter-group')).toBeVisible()

  // Given 第一组条件无法匹配当前未审核单据，When 增加第二个 AND 组，Then OR 组合仍能命中目标单据。
  await page.getByTestId('add-root-filter-group').click()
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 2, '采购日期')
  await chooseZSelect(page, '筛选操作符', 2, '等于')
  const advancedDateInput = page.getByLabel('筛选日期', { exact: true })
  await expect(advancedDateInput).toHaveAttribute('placeholder', '')
  // Given 真实采购订单高级筛选中的日期字段，When 日期输入框获得焦点，Then 日历自动打开且不显示独立日历按钮。
  await advancedDateInput.focus()
  await expect(page.getByRole('button', { name: '打开筛选日期日历', exact: true })).toHaveCount(0)
  const advancedDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(advancedDateCalendar).toBeVisible()
  const advancedCalendarBounds = await advancedDateCalendar.boundingBox()
  expect(advancedCalendarBounds).not.toBeNull()
  expect(advancedCalendarBounds!.x).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.y).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.x + advancedCalendarBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(advancedCalendarBounds!.y + advancedCalendarBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const advancedCalendarZIndex = await advancedDateCalendar.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))
  expect(advancedCalendarZIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(advancedDateCalendar).toBeHidden()
  await advancedDateInput.fill('2026-12-02')
  // Given 高级筛选日期值已填写，Then 输入本身有足够文本空间，不被清除按钮挤压。
  const advancedDateInputBounds = await advancedDateInput.boundingBox()
  expect(advancedDateInputBounds).not.toBeNull()
  expect(advancedDateInputBounds!.width).toBeGreaterThanOrEqual(190)
  // Given 高级筛选的日期值由 ZDatePicker 渲染，When 聚焦，Then 焦点样式与快速搜索保持一致。
  await expectSoftDatePickerFocus(page, advancedDateInput)
  await advancedDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/filter-date-focused.png' })
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 3, '状态')
  await chooseZSelect(page, '筛选操作符', 3, '等于')
  // 日期条件现在由独立的 ZDatePicker 提供名称“筛选日期”，因此这里只剩三个“筛选值”控件（含关联输入）。
  // Given 状态条件位于第二个嵌套条件组，When 选择未审核状态，Then 只操作该组内真实的 ZSelect，避免全页重复 aria-label 导致定位漂移。
  const nestedStatusValue = nestedGroups.nth(1).getByRole('combobox', { name: '筛选值', exact: true })
  await nestedStatusValue.click()
  const nestedStatusOptions = page.getByRole('listbox')
  await expect(nestedStatusOptions).toBeVisible()
  await nestedStatusOptions.getByRole('option', { name: '未审核', exact: true }).click()
  // Given 两个嵌套 AND 条件组已填写，When 保存视觉证据，Then 可检查完整高级筛选布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  // Then 用户看到“关闭 / 未审核”，但查询树中的状态仍使用稳定值 Closed / Draft。
  const localizedStatusFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"value":"Closed"') && filters.includes('"value":"Draft"')
  })
  await page.getByRole('button', { name: '应用筛选' }).click()
  const localizedStatusRequest = await localizedStatusFilterRequest
  const localizedStatusFilters = new URL(localizedStatusRequest.url()).searchParams.get('filters') ?? ''
  expect(localizedStatusFilters).toContain('"value":"Closed"')
  expect(localizedStatusFilters).toContain('"value":"Draft"')
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  await expect(page.getByText('状态：未审核')).toHaveCount(0)
  // Given 快速搜索和高级筛选共生效五条条件，When 查看筛选按钮，Then 显示统一条件数量并提供一键清除。
  const filterButton = page.getByRole('button', { name: '筛选', exact: true })
  await expect(filterButton).toContainText('5')
  const clearAllResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && !url.searchParams.has('filters')
  })
  await page.getByRole('button', { name: '清除所有筛选条件' }).click()
  await clearAllResponse
  await expect(filterButton).not.toContainText('5')

  // Given 当前列表按默认最后更新时间排序，When 点击采购日期表头，Then 服务端收到升序排序请求。
  const sortedResponse = page.waitForResponse(response =>
    response.url().includes('sortField=order_date') && response.url().includes('sortDirection=asc'))
  await liveGridRegion.getByRole('button', { name: '采购日期', exact: true }).click()
  await sortedResponse
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list.png', fullPage: true })

  // Given 列表可能包含其他测试遗留的历史记录，When 重新按当前供应商快速搜索，Then 目标订单进入当前页。
  const supplierQuickSearch = page.getByRole('combobox', { name: '供应商' })
  // 清空后重新输入，确保即使输入框保留了旧显示文本，也会触发新的关联搜索。
  await supplierQuickSearch.fill('')
  const supplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await supplierQuickSearch.fill(supplierName)
  const supplierSearchResult = await supplierSearchResponse
  expect(supplierSearchResult.ok()).toBeTruthy()
  const supplierSearchData = await supplierSearchResult.json() as { items: Array<{ label: string }> }
  expect(supplierSearchData.items.some(option => option.label === supplierName)).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  const targetSupplierResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('option', { name: supplierName }).click()
  await targetSupplierResponse
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)

  // Given 列表中的目标采购订单，When 打开并返回列表，Then 搜索与筛选状态由工作区恢复。
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.getByTestId('document-edit').click()
  const saveButton = page.getByTestId('document-save')
  // 先编辑字段使表单进入 dirty 状态；干净表单禁用保存按钮是正常的防误操作行为。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-03')
  await expect(saveButton).toBeEnabled()

  // Given 已加载且有未保存修改的未审核单据，When 另一个请求先更新版本，Then 当前表单提交旧版本必须提示乐观锁冲突。
  const beforeConflict = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  const originalLine = (beforeConflict.items as Record<string, unknown>[])[0]!
  const originalVersion = Number(beforeConflict.version)
  expect(originalVersion).toBeGreaterThan(0)
  const concurrent = await request.put(api + '/api/v1/documents/purchase_order/' + orderId, {
    data: {
      version: originalVersion,
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-04',
      items: [{
        id: originalLine.id,
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(concurrent.ok()).toBeTruthy()
  expect(Number((await concurrent.json()).version)).toBe(originalVersion + 1)
  await saveButton.click()
  await expect(page.getByText('这张采购订单已被其他用户修改。请重新加载最新版本后再继续。')).toBeVisible()
  await page.getByRole('button', { name: '重新加载最新版本' }).click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-04')
  await page.getByRole('button', { name: '编辑', exact: true }).click()

  // Given 已重新加载服务端最新版本，When 再次修改并保存，Then 新版本应成功持久化。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-05')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  const updated = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(updated.version).toBe(originalVersion + 2)
  expect(updated.order_date).toBe('2026-12-05')

  // Given 列表仍保留快速搜索与已应用筛选，When 清除筛选，Then 只清空筛选条件而保留快速搜索。
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')

  // Given 当前供应商快速搜索与表头排序已生效，When 再应用状态筛选，Then 刷新必须完整保留搜索、筛选、排序和页码。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '未审核')
  await page.getByRole('button', { name: '应用筛选' }).click()
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')
  const refreshWithQuery = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('sortField') === 'order_date' &&
      url.searchParams.get('sortDirection') === 'asc' &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"status"') && filters.includes('Draft')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshWithQuery

  // Given 当前页有两条符合条件的采购订单，When 选中其中一条并导出已选记录，Then XLSX 工作簿只能包含表头和这一条记录。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const selectedExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /导出已选记录（1）/ }).click()
  const selectedDownload = await selectedExport
  expect(selectedDownload.suggestedFilename()).toBe('purchase_order-selected.xlsx')
  const selectedXlsx = await readFile((await selectedDownload.path())!)
  const selectedWorkbook = selectedXlsx.toString('utf8')
  expect(selectedXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(selectedWorkbook).toContain('xl/worksheets/sheet1.xml')
  expect(selectedWorkbook.match(/<row r=/g)).toHaveLength(2)
  expect(selectedWorkbook).toContain(supplierName)

  // Given 已选记录导出完成，When 导出当前页，Then XLSX 工作簿应包含当前页两条记录而非仅选中行。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const pageExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出当前页' }).click()
  const pageDownload = await pageExport
  expect(pageDownload.suggestedFilename()).toBe('purchase_order-page.xlsx')
  const pageXlsx = await readFile((await pageDownload.path())!)
  const pageWorkbook = pageXlsx.toString('utf8')
  expect(pageXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(pageWorkbook.match(/<row r=/g)).toHaveLength(3)
  expect(pageWorkbook.match(new RegExp(supplierName, 'g'))).toHaveLength(2)

  // Given 快速搜索输入框位于更多菜单之外，When 点击更多菜单外的快速搜索输入框，Then 菜单应关闭且输入值保持不变。
  const outsideMenuTarget = await page.locator('input[aria-label="采购日期"]').boundingBox()
  expect(outsideMenuTarget).not.toBeNull()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await page.mouse.click(
    outsideMenuTarget!.x + outsideMenuTarget!.width / 2,
    outsideMenuTarget!.y + outsideMenuTarget!.height / 2,
  )
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)

  // Given 快速搜索、筛选和排序均已设置，When 选择更多菜单中的清除查询条件，Then 所有查询条件清空并回到第一页。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const clearQueryResponses: string[] = []
  const captureClearQueryResponse = (response: import('@playwright/test').Response) => {
    const url = new URL(response.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null) {
      clearQueryResponses.push(response.url())
    }
  }
  page.on('response', captureClearQueryResponse)
  const clearQueryResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null
  })
  await page.getByRole('menuitem', { name: '清除查询条件' }).click()
  await clearQueryResponse
  await page.waitForLoadState('networkidle')
  page.off('response', captureClearQueryResponse)
  expect(clearQueryResponses).toHaveLength(1)
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue('')
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '更多' })).toBeVisible()
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '新建' })).toBeVisible()

  // Given 当前采购订单列表有数据，When 将日期筛选为不存在的日期，Then 显示区别于真正空列表的无搜索结果状态。
  const noSearchResults = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      (url.searchParams.get('filters') ?? '').includes('1900-01-01')
  })
  await page.locator('input[aria-label="采购日期"]').fill('1900-01-01')
  await noSearchResults
  await expect(page.getByRole('status').filter({ hasText: '未找到匹配记录' })).toBeVisible()
  await expect(page.getByRole('button', { name: '清除搜索条件' })).toBeVisible()
  // Given 日期输入框聚焦后打开日历浮层。
  // When 用户先按 Escape 关闭日历。
  // Then 点击清除搜索条件时不再被日期浮层拦截。
  const purchaseDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(purchaseDateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(purchaseDateCalendar).toBeHidden()
  await page.getByRole('button', { name: '清除搜索条件' }).click()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()

  // Given Supplier Metadata 未声明 views.list.quickFilters，When 打开供应商列表，Then 不应出现快速搜索控件。
  const supplierMetadataResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/metadata/supplier'))
  const supplierListResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier'))
  await page.goto('/developer/lists/supplier')
  await Promise.all([supplierMetadataResponse, supplierListResponse])
  const supplierToolbar = page.getByRole('button', { name: '新建' }).locator('xpath=ancestor::header[1]')
  await expect(supplierToolbar.locator('input, [role="combobox"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '筛选', exact: true })).toBeVisible()

  // Given 列表切换到 Pad 竖屏，When 检查顶部和底部工具栏，Then 筛选、更多、新建仍在顶部，底栏只有导出、刷新并保持单行。
  await page.setViewportSize({ width: 768, height: 900 })
  const narrowQuickSearch = page.getByTestId('list-quick-search')
  const narrowToolbar = page.getByTestId('list-toolbar-actions')
  const narrowQuickBounds = await narrowQuickSearch.boundingBox()
  const narrowToolbarBounds = await narrowToolbar.boundingBox()
  const narrowWorkspaceBounds = await page.locator('.workspace-main').boundingBox()
  expect(narrowQuickBounds).not.toBeNull()
  expect(narrowToolbarBounds).not.toBeNull()
  expect(narrowWorkspaceBounds).not.toBeNull()
  expect(Math.abs(narrowQuickBounds!.y - narrowToolbarBounds!.y)).toBeLessThan(2)
  expect(narrowQuickBounds!.x + narrowQuickBounds!.width).toBeLessThanOrEqual(narrowToolbarBounds!.x + 1)
  expect(narrowToolbarBounds!.x + narrowToolbarBounds!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width)

  const narrowTopActions = page.getByTestId('list-toolbar-actions')
  await expect(narrowTopActions.getByRole('button', { name: '筛选' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '更多' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '新建' })).toBeVisible()
  const narrowFooterActions = page.getByTestId('list-footer-actions')
  const narrowButtonBounds = await Promise.all(['导出', '刷新'].map(async label =>
    narrowFooterActions.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(narrowButtonBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < narrowButtonBounds.length; index++) {
    const firstCenter = narrowButtonBounds[0]!.y + narrowButtonBounds[0]!.height / 2
    const currentCenter = narrowButtonBounds[index]!.y + narrowButtonBounds[index]!.height / 2
    expect(Math.abs(currentCenter - firstCenter)).toBeLessThan(3)
    expect(narrowButtonBounds[index]!.x).toBeGreaterThan(narrowButtonBounds[index - 1]!.x)
  }
  expect(narrowButtonBounds[1]!.x + narrowButtonBounds[1]!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width + 1)


  // Given 供应商列表正常加载，When 服务端返回空集合，Then 显示真正的无数据状态而非无搜索结果。
  await page.setViewportSize({ width: 1280, height: 900 })
  const supplierListRoute = '**/api/v1/documents/supplier*'
  await page.route(supplierListRoute, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 }),
  }))
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: '暂无数据' })).toBeVisible()
  await expect(page.getByText('未找到匹配记录')).toHaveCount(0)
  await page.unroute(supplierListRoute)

  // Given 列表服务暂时不可用，When 加载失败，Then 显示错误状态和可执行的重试操作。
  await page.route(supplierListRoute, route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: '测试用服务暂不可用' }),
  }))
  await page.reload()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
  await page.unroute(supplierListRoute)
  const retryResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier') &&
    response.ok(),
  )
  await page.getByRole('button', { name: '重试' }).click()
  await retryResponse
  // Then 重试恢复真实 API 后应重新显示服务端记录，并清除加载错误。
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toHaveCount(0)

})

test('真实 PostgreSQL API：删除单据需版本匹配并级联删除明细', async ({ request }) => {
  // Given 独立的供应商、物料和含一条明细的采购订单，When 执行删除链路，Then 真实 PostgreSQL 数据必须遵守版本保护和明细级联规则。
  const suffix = randomUUID().replaceAll('-', '')
  const supplierResponse = await request.post(api + '/api/v1/documents/supplier', {
    data: {
      supplier_code: 'LUI-DELETE-' + suffix,
      supplier_name: 'Delete Test Supplier ' + suffix,
      status: 'Active',
    },
  })
  expect(supplierResponse.ok()).toBeTruthy()
  const supplier = await supplierResponse.json() as { id: string }

  const itemResponse = await request.post(api + '/api/v1/documents/item', {
    data: {
      item_code: 'LUI-DELETE-' + suffix,
      item_name: 'Delete Test Item ' + suffix,
      item_type: 'Raw Material',
      description: 'Document delete integration test',
    },
  })
  expect(itemResponse.ok()).toBeTruthy()
  const item = await itemResponse.json() as { id: string }

  const createResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-22',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(createResponse.ok()).toBeTruthy()
  const created = await createResponse.json() as { id: string; version: number }
  expect(created.id).toBeTruthy()

  // Then 真实数据库中确实存在一条子表明细，为后续验证数据库 ON DELETE CASCADE 提供前置条件。
  const getCreated = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(getCreated.ok()).toBeTruthy()
  const original = await getCreated.json() as {
    version: number
    supplier: string
    currency: string
    items: Array<{ id: string; item: string; unit: string; quantity: number; unit_price: number }>
  }
  expect(original.items).toHaveLength(1)
  expect(original.items[0]?.id).toBeTruthy()

  // Given 单据已更新到新版本，When 客户端仍使用旧版本删除，Then Runtime / PostgreSQL 必须拒绝并保留父单据及明细。
  const updateResponse = await request.put(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: {
      version: original.version,
      supplier: original.supplier,
      currency: original.currency,
      order_date: '2026-12-23',
      items: [{
        id: original.items[0]!.id,
        item: original.items[0]!.item,
        unit: original.items[0]!.unit,
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(updateResponse.ok()).toBeTruthy()
  const updated = await updateResponse.json() as { version: number }
  expect(updated.version).toBe(original.version + 1)

  const staleDelete = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: original.version },
  })
  expect(staleDelete.status()).toBe(409)
  const conflict = await staleDelete.json() as { code: string }
  expect(conflict.code).toBe('VERSION_CONFLICT')
  const retainedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(retainedResponse.ok()).toBeTruthy()
  const retained = await retainedResponse.json() as { version: number; items: unknown[] }
  expect(retained.version).toBe(updated.version)
  expect(retained.items).toHaveLength(1)

  // When 使用最新版本删除，Then DocumentRoutes 返回 204，且父记录删除成功（数据库外键负责级联删除子表明细）。
  const deleteResponse = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: updated.version },
  })
  expect(deleteResponse.status()).toBe(204)
  const deletedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(deletedResponse.status()).toBe(404)
})


test('通用档案表单仅保留标题，不重复显示顶部编号和状态', async ({ page, request }) => {
  const suffix = randomUUID().replaceAll('-', '')
  const supplierCode = 'UI-HEADER-' + suffix
  const supplierName = 'Header Test Supplier ' + suffix

  // Given 创建一条包含编号和状态的供应商档案。
  const response = await request.post(api + '/api/v1/documents/supplier', {
    data: { supplier_code: supplierCode, supplier_name: supplierName, status: 'Active' },
  })
  expect(response.ok()).toBeTruthy()
  const supplier = await response.json() as { id: string }

  // When 打开不使用 columns 分组的供应商通用表单。
  await page.goto('/developer/documents/supplier/' + supplier.id)
  const form = page.getByTestId('document-form')
  // Then 表单不再额外重复显示 DocType 名称；统一使用基本信息分组标题和右侧编辑操作。
  await expect(form.getByRole('heading', { level: 1 })).toHaveCount(0)
  await expect(form.getByRole('heading', { level: 2, name: '基本信息' })).toBeVisible()
  await expect(form.getByTestId('document-edit')).toBeVisible()
  await expect(form.getByRole('combobox', { name: '状态' })).toBeVisible()
  await expect(form.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
})
))
    await supplierTab.close()
  }
  // Given 供应商字段是原生链接，When 用户右键打开浏览器上下文菜单，Then 当前页面不应被导航。
  const orderFormPath = new URL(page.url()).pathname
  await supplierInput.click({ button: 'right' })
  expect(new URL(page.url()).pathname).toBe(orderFormPath)
  const [supplierReadonlyStyle, contactReadonlyStyle] = await Promise.all([
    supplierInput.evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
    page.getByLabel('联系人', { exact: true }).evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
  ])
  expect(supplierReadonlyStyle).toEqual(contactReadonlyStyle)
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  // Given 已保存单据处于只读模式，When 查看日期和关联控件，Then 不显示清除或日历入口。
  await expect(page.getByRole('button', { name: '清除日期' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '清除关联' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开采购日期日历' })).toHaveCount(0)
  await expect(page.getByLabel('联系人', { exact: true })).toHaveValue('采购联系人甲')
  await expect(page.getByLabel('采购员', { exact: true })).toHaveValue('采购员甲')
  await expect(page.getByLabel('付款条件', { exact: true })).toHaveValue('月结 30 天')
  const reloadedStatus = page.getByRole('combobox', { name: '状态' })
  await expect(reloadedStatus).toBeVisible()
  await expect(reloadedStatus).toContainText('未审核')
  await expect(reloadedStatus).toBeDisabled()
  await expect(reloadedStatus.locator('svg')).toHaveCount(0)
  await supplierInput.click()
  await expect(page).toHaveURL(new RegExp('/developer/documents/Supplier/' + supplier.id))
  await expect(page.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
  await page.goBack()
  await expect(supplierInput).toHaveRole('link')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await page.getByTestId('form-more-toggle').click()
  await expect(page.getByLabel('交易方式', { exact: true })).toHaveValue('FOB')
  await expect(page.getByLabel('目的地', { exact: true })).toHaveValue('上海')
  await expect(page.getByLabel('目的港', { exact: true })).toHaveValue('上海港')
  await expect(page.getByLabel('承运人', { exact: true })).toHaveValue('测试承运商')
  await expect(page.getByLabel('供应商订单号', { exact: true })).toHaveValue('SUP-SO-001')
  await expect(page.getByLabel('采购组', { exact: true })).toHaveValue('机械采购组')
  await expect(page.getByLabel('申请人', { exact: true })).toHaveValue('申请人甲')
  await expect(page.getByLabel('汇率', { exact: true })).toHaveValue('7.125')
  await expect(page.getByLabel('语言', { exact: true })).toHaveValue('中文')
  await expect(page.getByLabel('合同日期', { exact: true })).toHaveValue('2026-11-30')
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('测试采购订单备注')

  // Given 采购订单处于编辑模式，When 修改备注并保存，Then 保存后恢复只读状态，不再出现编辑取消操作。
  await page.getByTestId('document-edit').click()
  await expect(page.getByLabel('联系人', { exact: true })).toBeEnabled()
  await expect(supplierInput).toHaveAttribute('role', 'combobox')
  await expect(supplierInput).not.toHaveAttribute('readonly', '')
  // Given 用户重新进入编辑模式，When 检查字段清除入口，Then 有值的可编辑关联和日期字段显示统一清除操作。
  await expect(basicInfoGrid.getByRole('button', { name: '清除关联' })).toHaveCount(2)
  await expect(basicInfoGrid.getByRole('button', { name: '清除日期' })).toHaveCount(2)
  await page.getByLabel('备注', { exact: true }).fill('编辑模式保存的备注')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await expect(page.getByTestId('document-save')).toHaveText('保存')
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await expect(page.getByLabel('联系人', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('编辑模式保存的备注')
  await expect(page.getByLabel('备注', { exact: true })).toBeDisabled()
  await expect(page.getByTestId('document-cancel-edit')).toHaveCount(0)


  // Given 列表中需要至少两页数据，When 准备独立供应商的订单，Then 分页查询可以覆盖第二页。
  for (let index = 0; index < 21; index++) {
    const pageSupplierResponse = await request.post(api + '/api/v1/documents/supplier', {
      data: {
        supplier_code: 'LUI-PAGE-' + suffix + '-' + index,
        supplier_name: 'List Page Supplier ' + suffix + '-' + index,
        status: 'Active',
      },
    })
    expect(pageSupplierResponse.ok()).toBeTruthy()
    const pageSupplier = await pageSupplierResponse.json() as { id: string }
    const pageOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
      data: {
        supplier: pageSupplier.id,
        currency: '00000000-0000-0000-0000-000000000102',
        order_date: '2026-12-01',
        items: [{
          item: item.id,
          unit: '00000000-0000-0000-0000-000000000104',
          quantity: 1,
          unit_price: 10,
        }],
      },
    })
    expect(pageOrderResponse.ok()).toBeTruthy()
  }

  // Given 列表已有超过一页的记录，When 进入第二页，Then 页码和数据均由服务端分页返回。
  const observedListRequests: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/documents/purchase_order')) observedListRequests.push(request.url())
  })
  const initialListResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('filters') === null
  })
  await page.goto('/developer/lists/purchase_order')
  await initialListResponse
  // Given 列表已完成 Metadata 和首屏数据加载，When Metadata 配置的快速搜索字段显示，Then 各字段独立呈现。
  await expect(page.getByRole('combobox', { name: '供应商' })).toBeVisible()
  await expect(page.locator('input[aria-label="采购日期"]')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '状态', exact: true })).toBeVisible()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()
  // Given 采购订单列表首屏已加载，When 检查表格左侧结构，Then 行号固定在复选框之前。
  await expect(page.locator('thead th').first()).toHaveText('#')
  await expect(page.locator('thead th').nth(1).getByRole('checkbox')).toBeVisible()
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('1')

  // Given 真实 API 列表已渲染采购订单数据，When 检查数值对齐、自定义 renderer 和滚动区域。
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toHaveClass(/text-right/)
  const supplierLink = page.locator('td[data-column-id="supplier"] button').first()
  await expect(supplierLink).toBeVisible()
  // Given 采购订单列表有真实数据，When 点击当前行的供应商 Link，Then 打开对应供应商档案。
  await supplierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/Supplier/')
  await expect(page.getByLabel('供应商名称', { exact: true })).toBeVisible()
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  const supplierTab = workspaceTabs.locator('.workspace-tab[aria-current="page"]')
  await expect(supplierTab).toBeVisible()
  await expect(supplierTab).toContainText('供应商 · ')
  expect(await supplierTab.innerText()).not.toContain('属性')

  // Given 供应商档案已打开，When 浏览器返回，Then 原采购订单列表仍可继续操作。
  await page.goBack()
  await expect(page.locator('td[data-column-id="supplier"] button').first()).toBeVisible()

  // Given 采购订单列表有真实数据，When 用户勾选第一条订单，Then 已选数量与当前行复选框同步。
  const listPaginationBeforeSwitch = page.getByTestId('list-pagination')
  const selectedBeforeTabSwitch = page.getByRole('checkbox', { name: '选择第 1 行' })
  await selectedBeforeTabSwitch.check()
  await expect(listPaginationBeforeSwitch).toContainText('已选 1 条')

  // Given 采购订单列表有真实数据，When 点击采购订单业务编号，Then 打开当前采购订单；日期等普通字段不导航。
  const identifierLink = page.locator('td[data-column-id="purchase_order_no"] button').first()
  await expect(identifierLink).toBeVisible()
  const visibleOrderNumber = (await identifierLink.innerText()).trim()
  await expect(page.locator('td[data-column-id="order_date"] button')).toHaveCount(0)
  await identifierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/purchase_order/')
  await expect(page.getByLabel('采购订单编号', { exact: true })).toHaveValue(visibleOrderNumber)
  const purchaseOrderTab = page.getByRole('navigation', { name: '工作区标签' })
    .locator('.workspace-tab-item').filter({ hasText: visibleOrderNumber }).locator('.workspace-tab')
  await expect(purchaseOrderTab).toHaveText(`${visibleOrderNumber}属性`)

  // Given 当前采购订单已打开且列表之前勾选了一条记录，When 用户在工作区标签栏切回采购订单列表。
  const purchaseListTab = workspaceTabs.getByRole('button', { name: '采购订单', exact: true })
  await expect(purchaseListTab).toBeVisible()
  const firstListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/developer/lists/purchase_order')
  await firstListReloadAfterTabSwitch
  await expect(page.locator('td[data-column-id="purchase_order_no"] button').first()).toBeVisible()

  // Then 相同业务记录仍保持勾选，分页摘要仍显示一条已选记录，而不是因重新请求同一页被清空。
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  // When 再次切到单据标签并切回列表，Then 选择状态仍然跟随记录 ID 稳定恢复。
  await purchaseOrderTab.click()
  await expect(page.getByTestId('document-form')).toBeVisible()
  const secondListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await secondListReloadAfterTabSwitch
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  const liveGridRegion = page.getByTestId('data-grid-scroll-region')
  await expect(liveGridRegion).toBeVisible()
  await expect(liveGridRegion.locator('thead th').first()).toHaveCSS('position', 'sticky')

  // Given 桌面或 Pad 触屏设备，When 检查列宽手柄的真实命中区域。
  const liveResizeHandle = page.locator('.column-resize-handle').first()
  await expect(liveResizeHandle).toBeVisible()
  const isCoarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  await expect(liveResizeHandle).toHaveCSS('width', isCoarsePointer ? '40px' : '12px')
  // Given Pad 没有稳定 Hover 状态，When 显示列宽调整手柄，Then 触屏设备仍应看到可操作的视觉分隔线。
  const resizeIndicatorOpacity = await liveResizeHandle.evaluate(element => getComputedStyle(element, '::after').opacity)
  expect(resizeIndicatorOpacity).toBe(isCoarsePointer ? '1' : '0')
  const originalColumnWidth = Number(await liveResizeHandle.getAttribute('aria-valuenow'))
  await liveResizeHandle.focus()
  await page.keyboard.press('ArrowRight')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth + 16))
  await page.keyboard.press('ArrowLeft')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth))

  // Given 桌面列表有三项 Metadata 快速搜索，When 切换到 Pad 竖屏宽度，Then 仅快速筛选区换行，右侧筛选入口固定在顶端。
  const desktopViewport = page.viewportSize()
  if (!desktopViewport) throw new Error('浏览器视口尺寸不可用')
  await page.setViewportSize({ width: 768, height: 1024 })
  if (isCoarsePointer) {
    // Then Pad 竖屏下表格仍保留业务列宽，通过横向滚动访问最右侧关键字段。
    const padGridDimensions = await liveGridRegion.evaluate(element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }))
    expect(padGridDimensions.scrollWidth).toBeGreaterThan(padGridDimensions.clientWidth)
    await liveGridRegion.evaluate(element => { element.scrollLeft = element.scrollWidth })
    await expect.poll(() => liveGridRegion.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await expect(page.locator('td[data-column-id="total_amount"]').first()).toBeInViewport()
  }
  const quickSearchRegion = page.getByTestId('list-quick-search')
  const toolbarRegion = page.getByTestId('list-toolbar-actions')
  await expect(quickSearchRegion).toBeVisible()
  await expect(toolbarRegion).toBeVisible()
  // Then 快速搜索只使用 placeholder 与 aria 名称，不额外渲染可见字段标签。
  await expect(quickSearchRegion.locator('label')).toHaveCount(0)
  const padSearchBounds = await quickSearchRegion.boundingBox()
  const padToolbarBounds = await toolbarRegion.boundingBox()
  const padQuickFields = await Promise.all([
    page.getByRole('combobox', { name: '供应商' }).boundingBox().then(bounds => ({ label: '供应商', bounds })),
    page.locator('input[aria-label="采购日期"]').locator('..').boundingBox().then(bounds => ({ label: '采购日期', bounds })),
    quickSearchRegion.getByRole('combobox', { name: '状态', exact: true }).boundingBox().then(bounds => ({ label: '状态', bounds })),
  ])
  console.log('[Pad quick-search field bounds]', JSON.stringify(padQuickFields))
  expect(padSearchBounds).not.toBeNull()
  expect(padToolbarBounds).not.toBeNull()
  expect(Math.abs(padToolbarBounds!.y - padSearchBounds!.y)).toBeLessThan(2)
  expect(padSearchBounds!.x + padSearchBounds!.width).toBeLessThanOrEqual(padToolbarBounds!.x + 1)
  expect(padToolbarBounds!.x + padToolbarBounds!.width).toBeLessThanOrEqual(768)
  for (const field of padQuickFields) {
    expect(field.bounds, field.label + ' 快速搜索控件').not.toBeNull()
    expect(field.bounds!.width, field.label + ' 快速搜索控件宽度').toBeGreaterThanOrEqual(140)
    expect(field.bounds!.x, field.label + ' 快速搜索控件左边界').toBeGreaterThanOrEqual(0)
    expect(field.bounds!.x + field.bounds!.width, field.label + ' 快速搜索控件右边界').toBeLessThanOrEqual(768)
  }
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list-pad-portrait.png', fullPage: true })

  // Given Pad 竖屏列表表格存在横向溢出，When 用户聚焦滚动区域，Then 可通过键盘访问并看到滚动提示。
  const gridRegion = page.getByRole('region', { name: '数据表格，可横向滚动查看全部字段' })
  await expect(gridRegion).toBeVisible()
  await expect(gridRegion).toHaveAttribute('tabindex', '0')
  await expect.poll(() => gridRegion.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  // Given 前面的触屏命中测试可能已滚动到表格右侧，When 验证初始提示，Then 先回到最左侧确保提示状态一致。
  await gridRegion.evaluate(element => { element.scrollLeft = 0 })
  await expect.poll(() => gridRegion.evaluate(element => element.scrollLeft)).toBe(0)
  await expect(page.getByText('可横向滚动查看全部字段')).toBeVisible()
  await gridRegion.focus()
  await expect(gridRegion).toBeFocused()

  // When 用户滚动到表格最右侧，Then 固定选择列仍贴合滚动区域左边缘，滚动提示同步告知可向左返回。
  const gridBounds = await gridRegion.boundingBox()
  expect(gridBounds).not.toBeNull()
  await gridRegion.hover()
  const initialHorizontalScroll = await gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
  })
  expect(initialHorizontalScroll.max).toBeGreaterThan(0)
  // 将指针固定在冻结行号单元格；普通文本单元格可能触发 Tooltip 并截获后续滚轮事件。
  const wheelTarget = gridRegion.locator('tbody tr').first().locator('td').first()
  // 发送多次真实水平滚轮输入；个别输入可能被浏览器合并或忽略，不以单次滚动是否推进作为失败条件。
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const currentScroll = await gridRegion.evaluate(element => {
      const style = getComputedStyle(element)
      const scrollportWidth = element.offsetWidth -
        (Number.parseFloat(style.borderLeftWidth) || 0) -
        (Number.parseFloat(style.borderRightWidth) || 0)
      return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
    })
    if (currentScroll.left >= currentScroll.max - 1) break
    await wheelTarget.hover()
    await page.mouse.wheel(1200, 0)
    await page.waitForTimeout(100)
  }
  // 最终仍必须真实抵达滚动容器右边界；不以 scrollLeft > 0 代替最右端验收。
  await expect.poll(() => gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return element.scrollLeft + scrollportWidth >= element.scrollWidth - 1
  }), { interval: 50, timeout: 5_000 }).toBe(true)
  const selectionCellBounds = await gridRegion.locator('tbody tr').first().locator('td').first().boundingBox()
  expect(selectionCellBounds).not.toBeNull()
  expect(Math.abs(selectionCellBounds!.x - gridBounds!.x - 1)).toBeLessThan(3)
  await expect.poll(() => page.getByText('已到最右侧，可向左滚动查看').count()).toBe(1)
  // Then 最右侧业务字段必须实际进入视口，而不是仅有非零滚动偏移。
  await expect(page.locator('th[data-column-id="total_amount"]').first()).toBeInViewport()

  await page.setViewportSize(desktopViewport)

  // Given 采购订单列表已加载，When 核对控件与表格尺寸，Then 实际渲染高度必须与共享 Design Tokens 一致。
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  // Given 采购订单包含日期和金额字段，When 列表渲染，Then 日期居中、金额右对齐且数字等宽。
  const orderDateCell = page.locator('td[data-column-id="order_date"]').first()
  const totalAmountCell = page.locator('td[data-column-id="total_amount"]').first()
  await expect(page.locator('th[data-column-id="order_date"]')).toHaveClass(/text-center/)
  await expect(orderDateCell).toHaveClass(/text-center/)
  await expect(page.locator('th[data-column-id="total_amount"]')).toHaveClass(/text-right/)
  await expect(totalAmountCell).toHaveClass(/text-right/)
  expect(await orderDateCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  expect(await totalAmountCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  const renderedHeights = await page.evaluate(() => ({
    input: getComputedStyle(document.querySelector('input[aria-label="采购日期"]')!).height,
    smallButton: getComputedStyle(document.querySelector('.ztx-button')!).height,
    filterButton: getComputedStyle(document.querySelector('button[aria-label="筛选"]')!).height,
    refreshButton: getComputedStyle(document.querySelector('button[aria-label="刷新"]')!).height,
    tableHeader: getComputedStyle(document.querySelector('thead tr')!).height,
    tableRow: Number.parseFloat(getComputedStyle(document.querySelector('tbody tr')!).height),
  }))
  const { tableRow, ...exactHeights } = renderedHeights
  // Pad 触屏设备采用 40px 触控目标；桌面端保持紧凑尺寸。
  expect(exactHeights).toMatchObject(isCoarsePointer ? {
    input: '40px',
    smallButton: '40px',
    filterButton: '40px',
    refreshButton: '40px',
  } : {
    input: '32px',
    smallButton: '28px',
    filterButton: '30px',
    refreshButton: '32px',
  })
  // DataGrid 在 coarse-pointer 下使用 40px 表头 / 行高；桌面保持 36px / 32px，边框与设备像素比允许 1px 误差。
  const expectedGridHeader = isCoarsePointer ? 40 : 36
  const expectedGridRow = isCoarsePointer ? 40 : 32
  expect(Math.abs(Number.parseFloat(exactHeights.tableHeader) - expectedGridHeader)).toBeLessThanOrEqual(1)
  expect(Math.abs(tableRow - expectedGridRow)).toBeLessThanOrEqual(1)
  // 通过日期快速搜索验证 21 条记录分页，条件必须作为结构化 filters 发送到服务端。
  const dateQuickInput = page.locator('input[aria-label="采购日期"]')
  await expect(dateQuickInput).toHaveAttribute('placeholder', '采购日期')
  // Given 快速搜索日期控件已显示，When 聚焦输入框，Then 必须使用 ZTX 主题焦点样式而非浏览器默认黑色轮廓。
  await expectSoftDatePickerFocus(page, dateQuickInput)
  await dateQuickInput.blur()
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await dateQuickInput.focus()
  await dateQuickInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })
  await dateQuickInput.blur()
  // Given 日期快速搜索为空，When 用户输入日期并按 Enter，Then 浏览器应真实发出结构化服务端查询请求。
  const dateFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  const dateFilterResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  // Given 日期快速搜索控件已显示，When 用户输入日期并按 Enter，Then 通过公开 v-model 事件立即触发服务端查询。
  await dateQuickInput.fill('2026-12-01')
  await dateQuickInput.press('Enter')
  const observedDateRequest = await dateFilterRequest
  const dateQuery = new URL(observedDateRequest.url()).searchParams
  expect(dateQuery.get('filters')).toContain('"field":"order_date"')
  expect(dateQuery.get('filters')).toContain('"value":"2026-12-01"')
  const dateFilterResponse = await dateFilterResponsePromise
  const dateFilterResult = await dateFilterResponse.json() as { total: number }
  // Given Playwright 失败重试可能保留上一次已提交的数据，When 按本测试日期查询，Then 至少应命中本轮创建的 21 张订单，并以 API 总数核对界面分页信息。
  expect(dateFilterResult.total, '日期筛选至少应命中本轮创建的 21 张订单').toBeGreaterThanOrEqual(21)
  await expect(page.getByTestId('list-pagination')).toContainText(dateFilterResult.total + ' 条记录')

  // Given 日期快速搜索已应用，When 清空单个字段，Then 应立即发送不含该字段的查询并回到第一页。
  const clearedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('page') === '1'
  })
  await dateQuickInput.fill('')
  await clearedDateResponse

  // Given 日期快速搜索已清空，When 输入值后不按 Enter，Then 防抖到期后仍应自动发起服务端查询。
  const debouncedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"order_date"') &&
      filters.includes('"value":"2026-12-01"')
  })
  await dateQuickInput.fill('2026-12-01')
  await debouncedDateResponse
  console.log('Observed purchase-order list requests:', observedListRequests)
  const pagination = page.getByRole('navigation', { name: '列表分页' })
  await expect(pagination).toBeVisible()
  await expect(pagination).toContainText(dateFilterResult.total + ' 条记录')
  // Given 当前页有可选记录，When 勾选一行，Then 分页摘要和导出菜单显示相同的已选数量。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await expect(pagination).toContainText('已选 1 条')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /导出已选记录（1）/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '第 2 页' })).toBeVisible()
  const pageTwoResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/documents/purchase_order?') && response.url().includes('page=2'))
  await page.getByRole('button', { name: '第 2 页' }).click()
  await pageTwoResponse
  await expect(pagination).toContainText('已选 0 条')
  await expect(page.getByRole('button', { name: '第 2 页' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')
  await expect(page.getByRole('row')).toHaveCount(Math.min(20, dateFilterResult.total - 20) + 1)

  // Given 用户位于筛选结果第 2 页，When 导出全部查询结果，Then 使用 pageSize=0 请求完整结果且不改变当前分页。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const allQueryExportMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allQueryExportMenu).toBeVisible()
  const allQueryExportResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"') &&
      (url.searchParams.get('filters') ?? '').includes('"value":"2026-12-01"')
  })
  const allQueryExportDownloadPromise = page.waitForEvent('download')
  await allQueryExportMenu.click()
  const allQueryExportResponse = await allQueryExportResponsePromise
  expect(allQueryExportResponse.ok()).toBeTruthy()
  const allQueryExportData = await allQueryExportResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allQueryExportData.pageSize).toBe(0)
  expect(allQueryExportData.total).toBe(dateFilterResult.total)
  expect(allQueryExportData.items).toHaveLength(dateFilterResult.total)
  const allQueryExportDownload = await allQueryExportDownloadPromise
  expect(allQueryExportDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const allQueryExportXlsx = await readFile((await allQueryExportDownload.path())!)
  const allQueryExportWorkbook = allQueryExportXlsx.toString('utf8')
  expect(allQueryExportXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(allQueryExportWorkbook.match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)
  await expect(pagination).toContainText(`第 2 / ${Math.ceil(dateFilterResult.total / 20)} 页`)
  await expect(page.locator('tbody tr')).toHaveCount(Math.min(20, dateFilterResult.total - 20))
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')

  // Given 日期筛选结果进入第 2 页，When 从每页条数下拉框选择“全部”，Then PostgreSQL API 返回全部匹配记录。
  const pageSizeSelect = pagination.getByRole('combobox', { name: '每页条数' })
  await expect(pageSizeSelect).toHaveText('20/页')
  const allRowsResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"')
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '全部', exact: true }).click()
  const allRowsResponse = await allRowsResponsePromise
  const allRowsResult = await allRowsResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allRowsResult.pageSize).toBe(0)
  expect(allRowsResult.total).toBe(dateFilterResult.total)
  expect(allRowsResult.items).toHaveLength(dateFilterResult.total)
  await expect(pagination).toContainText('第 1 / 1 页')
  // Then 无本地分页的 DataGrid 必须把服务端返回的所有匹配记录全部渲染出来。
  await expect(page.locator('tbody tr')).toHaveCount(dateFilterResult.total)

  // Then 分页本身已切换为“全部”时，不重复展示“导出当前页”，但保留全部查询结果入口。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toHaveCount(0)
  const allLoadedRowsMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allLoadedRowsMenu).toBeVisible()
  // Given 分页器已加载全部结果，When 导出全部查询结果，Then 直接复用页面数据，不重复请求 pageSize=0。
  const redundantAllExportRequests: string[] = []
  const captureRedundantAllExportRequest = (request: import('@playwright/test').Request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('pageSize') === '0') {
      redundantAllExportRequests.push(request.url())
    }
  }
  page.on('request', captureRedundantAllExportRequest)
  const loadedRowsDownloadPromise = page.waitForEvent('download')
  await allLoadedRowsMenu.click()
  const loadedRowsDownload = await loadedRowsDownloadPromise
  page.off('request', captureRedundantAllExportRequest)
  expect(redundantAllExportRequests).toHaveLength(0)
  expect(loadedRowsDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const loadedRowsXlsx = await readFile((await loadedRowsDownload.path())!)
  expect(loadedRowsXlsx.toString('utf8').match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)

  // Given 全部记录已验证，When 恢复每页 20 条并回到第 2 页，Then 后续刷新测试仍保持原有场景。
  const restorePageSizeResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '20'
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '20/页', exact: true }).click()
  await restorePageSizeResponse
  const restoredPageTwoResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2'
  })
  await page.getByRole('button', { name: '第 2 页' }).click()
  await restoredPageTwoResponse

  // Given 分页区已显示，When 检查桌面与 Pad 实际布局，Then 页码按钮符合设备触控尺寸。
  const paginationBounds = await pagination.boundingBox()
  const pageNumberBounds = await page.getByRole('button', { name: '第 2 页' }).boundingBox()
  expect(paginationBounds).not.toBeNull()
  expect(pageNumberBounds).not.toBeNull()
  if (isCoarsePointer) {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(40)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(40)
  } else {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(32)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(32)
  }

  // Given 快速搜索与原有顶部操作同时呈现，When 检查顶部工具栏，Then 筛选、更多、新建仍在右侧，快速筛选区可独立换行。
  const searchBounds = await page.locator('input[aria-label="采购日期"]').boundingBox()
  const quickSearchBounds = await page.getByTestId('list-quick-search').boundingBox()
  const toolbarBounds = await page.getByTestId('list-toolbar-actions').boundingBox()
  const filterBounds = await page.getByRole('button', { name: '筛选', exact: true }).boundingBox()
  expect(searchBounds).not.toBeNull()
  expect(quickSearchBounds).not.toBeNull()
  expect(toolbarBounds).not.toBeNull()
  expect(filterBounds).not.toBeNull()
  const isPadViewport = await page.evaluate(() => window.innerWidth <= 1200)
  if (isPadViewport) {
    expect(Math.abs(toolbarBounds!.y - quickSearchBounds!.y)).toBeLessThan(2)
    expect(quickSearchBounds!.x + quickSearchBounds!.width).toBeLessThanOrEqual(toolbarBounds!.x + 1)
    const workspaceBounds = await page.locator('.workspace-main').boundingBox()
    expect(workspaceBounds).not.toBeNull()
    expect(toolbarBounds!.x + toolbarBounds!.width).toBeLessThanOrEqual(workspaceBounds!.x + workspaceBounds!.width)
  } else {
    expect(Math.abs(
      (searchBounds!.y + searchBounds!.height / 2) - (filterBounds!.y + filterBounds!.height / 2),
    )).toBeLessThan(3)
    expect(filterBounds!.x).toBeGreaterThan(searchBounds!.x)
  }

  // Given 顶部原有操作与列表底栏操作均已呈现，When 检查按钮位置，Then 筛选、更多、新建留在顶部，只有导出、刷新位于底栏。
  const topActionGroup = page.getByTestId('list-toolbar-actions')
  const topActionBounds = await Promise.all(['筛选', '更多', '新建'].map(async label =>
    topActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(topActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < topActionBounds.length; index++) {
    expect(Math.abs(
      (topActionBounds[index]!.y + topActionBounds[index]!.height / 2) -
        (topActionBounds[0]!.y + topActionBounds[0]!.height / 2),
    )).toBeLessThan(3)
    expect(topActionBounds[index]!.x).toBeGreaterThan(topActionBounds[index - 1]!.x)
  }

  const footerActionGroup = page.getByTestId('list-footer-actions')
  const footerActionBounds = await Promise.all(['导出', '刷新'].map(async label =>
    footerActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(footerActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < footerActionBounds.length; index++) {
    expect(Math.abs(
      (footerActionBounds[index]!.y + footerActionBounds[index]!.height / 2) -
        (footerActionBounds[0]!.y + footerActionBounds[0]!.height / 2),
    )).toBeLessThan(2)
    expect(footerActionBounds[index]!.height).toBe(footerActionBounds[0]!.height)
    expect(footerActionBounds[index]!.x).toBeGreaterThan(footerActionBounds[index - 1]!.x)
  }
  const pagerBounds = await pagination.boundingBox()
  expect(pagerBounds).not.toBeNull()
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeGreaterThanOrEqual(0)
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeLessThanOrEqual(12)
  const sharedBounds = await Promise.all([
    page.getByRole('button', { name: '上一页' }).boundingBox(),
    page.getByRole('combobox', { name: '每页条数' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '导出' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).boundingBox(),
  ])
  expect(sharedBounds.every(Boolean)).toBe(true)
  const heights = sharedBounds.map(bounds => bounds!.height)
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
  const centers = sharedBounds.map(bounds => bounds!.y + bounds!.height / 2)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2)
  const icons = await Promise.all([
    footerActionGroup.getByRole('button', { name: '导出' }).locator('svg').boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).locator('svg').boundingBox(),
  ])
  expect(icons.every(Boolean)).toBe(true)
  expect(Math.abs(icons[0]!.width - icons[1]!.width)).toBeLessThan(1)
  expect(Math.abs(icons[0]!.height - icons[1]!.height)).toBeLessThan(1)
  await expect(footerActionGroup.getByRole('button', { name: '更多' })).toHaveCount(0)
  await expect(footerActionGroup.getByRole('button', { name: '新建' })).toHaveCount(0)
  // Given 导出入口可用，When 打开导出菜单，Then 只有统一入口并显示当前页导出动作。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Given 更多菜单打开，When 查看辅助动作，Then 刷新不在更多菜单中。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /刷新/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Given 当前位于第 2 页，When 点击独立刷新按钮，Then 保留页码和快速搜索条件；Escape 已关闭菜单，无需点击页面中央以免误触表格行。
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeVisible()
  const refreshResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2' &&
      (url.searchParams.get('filters') ?? '').includes('2026-12-01')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshResponse
  // Given 快速搜索输入使用 ZTX 统一输入控件，When 聚焦，Then 使用主题色边框和柔和焦点环，不出现浏览器默认黑色轮廓。
  const quickDateInput = page.locator('input[aria-label="采购日期"]')
  await expect(quickDateInput).toHaveAttribute('placeholder', '采购日期')
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await expectSoftDatePickerFocus(page, quickDateInput)
  await quickDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })

  // Given 用户选择供应商，When 提交 Link 快速搜索，Then 服务端查询使用关联记录 ID。
  await page.locator('input[aria-label="采购日期"]').fill('')
  const initialSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') && url.searchParams.get('q') === supplierName
  })
  const supplierFocusInput = page.getByRole('combobox', { name: '供应商' })
  await supplierFocusInput.fill(supplierName)
  await expectSoftLinkSelectFocus(supplierFocusInput)
  const linkFocusViewport = page.viewportSize()
  await supplierFocusInput.screenshot({
    path: `artifacts/frontend-visual-captures/link-select-focused-${linkFocusViewport?.width ?? 'unknown'}x${linkFocusViewport?.height ?? 'unknown'}.png`,
  })
  expect((await initialSupplierSearchResponse).ok()).toBeTruthy()
  const linkOptions = page.getByRole('listbox', { name: '关联选项' })
  await expect(linkOptions).toBeVisible()
  const linkOverlayStyle = await linkOptions.evaluate(element => ({
    position: getComputedStyle(element).position,
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(linkOverlayStyle.position).toBe('fixed')
  expect(linkOverlayStyle.zIndex).toBeGreaterThan(10)
  // Then 子级关联候选浮层也必须完整处于视口内，不能被页面边缘或滚动容器裁切。
  const linkOptionsBounds = await linkOptions.boundingBox()
  const linkViewport = page.viewportSize()
  expect(linkOptionsBounds).not.toBeNull()
  expect(linkOptionsBounds!.x).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.y).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.x + linkOptionsBounds!.width).toBeLessThanOrEqual(linkViewport!.width)
  expect(linkOptionsBounds!.y + linkOptionsBounds!.height).toBeLessThanOrEqual(linkViewport!.height)
  await page.getByRole('option', { name: supplierName }).click()
  const supplierFilterResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('combobox', { name: '供应商' }).press('Enter')
  await supplierFilterResponse
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')

  // Given 供应商 Link 快速搜索已生效，When 同时输入采购日期，Then 两个 Metadata 快速搜索条件以 AND 组合发送给服务端。
  const multiFieldResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"order_date"') && filters.includes('"value":"2026-12-02"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('2026-12-02')
  const multiFieldResult = await (await multiFieldResponse).json() as { total: number }
  expect(multiFieldResult.total).toBe(1)
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  // Given 两字段 AND 查询已验证，When 清空日期字段，Then 后续高级筛选仅保留供应商快速搜索条件。
  const dateClearedResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      !filters.includes('"field":"order_date"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('')
  await dateClearedResponse

  // Given 快速搜索已定位目标供应商，When 再创建同一供应商的另一张日期不同的订单，Then 复杂条件可以区分 AND 与 OR。
  const secondOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-03',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(secondOrderResponse.ok()).toBeTruthy()

  // Given 同一供应商有两张日期不同的订单，When 构建嵌套 AND/OR 条件，Then 只命中满足两个 AND 条件的目标订单。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const filterDialog = page.locator('[role="dialog"][aria-label="筛选条件"]')
  await expect(filterDialog).toBeVisible()
  // Given 初次打开普通筛选面板，When 查看默认内容，Then 直接展示字段、操作符和值控件（文本值或日期值）。
  await expect(page.getByLabel('筛选字段')).toBeVisible()
  await expect(page.getByLabel('筛选操作符')).toBeVisible()
  await expect(page.locator('[aria-label="筛选值"], [aria-label="筛选日期"]').first()).toBeVisible()
  // Given 基础筛选面板已打开，When 保存视觉证据，Then 可直接检查默认紧凑布局与按钮锚点。
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-basic.png', fullPage: true })
  const dialogBounds = await filterDialog.boundingBox()
  expect(dialogBounds).not.toBeNull()
  expect(dialogBounds!.width).toBeLessThanOrEqual(500)
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.y).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const filterOverlayStyle = await filterDialog.evaluate(element => ({
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(filterOverlayStyle.zIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(filterDialog).not.toBeVisible()
  // Given 筛选面板已关闭，When 重新打开后点击面板外的列表页脚，Then 面板应因外部交互关闭。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await page.locator('footer').first().click({ position: { x: 8, y: 8 } })
  await expect(filterDialog).not.toBeVisible()
  // Given 用户再次打开筛选面板，When 继续编辑高级条件，Then 面板状态应可正常恢复。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await expect(page.getByRole('button', { name: '+ 添加条件组' })).toHaveCount(0)
  await page.getByRole('button', { name: '高级条件' }).click()
  // Given 用户展开高级条件，When 保存视觉证据，Then 可检查 AND/OR 条件组的实际布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  await page.getByTestId('add-root-filter-group').click()
  // Given 默认条件行仍为空，When 转入嵌套条件组验证，Then 删除未填写的占位条件，避免它影响实际查询。
  await page.getByRole('button', { name: '删除条件' }).first().click()
  const nestedGroups = page.getByRole('group', { name: '嵌套筛选条件组' })
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '关闭')
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 1, '供应商')
  await chooseZSelect(page, '筛选操作符', 1, '等于')
  // Given 第二个嵌套条件是 Supplier Link，When 输入供应商名称，Then 只定位该组内真实的 Link combobox，避免与普通枚举 ZSelect 的同名可访问标签混淆。
  const advancedSupplierInput = nestedGroups.nth(0).locator('input[role="combobox"][aria-label="筛选值"]')
  await expect(advancedSupplierInput).toBeVisible()
  const advancedSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await advancedSupplierInput.fill(supplierName)
  await expect(advancedSupplierInput).toHaveValue(supplierName)
  expect((await advancedSupplierSearchResponse).ok()).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  await page.getByRole('option', { name: supplierName }).click()
  // 关联选项位于 body Teleport 中，但选择后不能关闭外层筛选面板。
  await expect(filterDialog).toBeVisible()
  await expect(page.getByTestId('add-root-filter-group')).toBeVisible()

  // Given 第一组条件无法匹配当前未审核单据，When 增加第二个 AND 组，Then OR 组合仍能命中目标单据。
  await page.getByTestId('add-root-filter-group').click()
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 2, '采购日期')
  await chooseZSelect(page, '筛选操作符', 2, '等于')
  const advancedDateInput = page.getByLabel('筛选日期', { exact: true })
  await expect(advancedDateInput).toHaveAttribute('placeholder', '')
  // Given 真实采购订单高级筛选中的日期字段，When 日期输入框获得焦点，Then 日历自动打开且不显示独立日历按钮。
  await advancedDateInput.focus()
  await expect(page.getByRole('button', { name: '打开筛选日期日历', exact: true })).toHaveCount(0)
  const advancedDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(advancedDateCalendar).toBeVisible()
  const advancedCalendarBounds = await advancedDateCalendar.boundingBox()
  expect(advancedCalendarBounds).not.toBeNull()
  expect(advancedCalendarBounds!.x).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.y).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.x + advancedCalendarBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(advancedCalendarBounds!.y + advancedCalendarBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const advancedCalendarZIndex = await advancedDateCalendar.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))
  expect(advancedCalendarZIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(advancedDateCalendar).toBeHidden()
  await advancedDateInput.fill('2026-12-02')
  // Given 高级筛选日期值已填写，Then 输入本身有足够文本空间，不被清除按钮挤压。
  const advancedDateInputBounds = await advancedDateInput.boundingBox()
  expect(advancedDateInputBounds).not.toBeNull()
  expect(advancedDateInputBounds!.width).toBeGreaterThanOrEqual(190)
  // Given 高级筛选的日期值由 ZDatePicker 渲染，When 聚焦，Then 焦点样式与快速搜索保持一致。
  await expectSoftDatePickerFocus(page, advancedDateInput)
  await advancedDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/filter-date-focused.png' })
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 3, '状态')
  await chooseZSelect(page, '筛选操作符', 3, '等于')
  // 日期条件现在由独立的 ZDatePicker 提供名称“筛选日期”，因此这里只剩三个“筛选值”控件（含关联输入）。
  // Given 状态条件位于第二个嵌套条件组，When 选择未审核状态，Then 只操作该组内真实的 ZSelect，避免全页重复 aria-label 导致定位漂移。
  const nestedStatusValue = nestedGroups.nth(1).getByRole('combobox', { name: '筛选值', exact: true })
  await nestedStatusValue.click()
  const nestedStatusOptions = page.getByRole('listbox')
  await expect(nestedStatusOptions).toBeVisible()
  await nestedStatusOptions.getByRole('option', { name: '未审核', exact: true }).click()
  // Given 两个嵌套 AND 条件组已填写，When 保存视觉证据，Then 可检查完整高级筛选布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  // Then 用户看到“关闭 / 未审核”，但查询树中的状态仍使用稳定值 Closed / Draft。
  const localizedStatusFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"value":"Closed"') && filters.includes('"value":"Draft"')
  })
  await page.getByRole('button', { name: '应用筛选' }).click()
  const localizedStatusRequest = await localizedStatusFilterRequest
  const localizedStatusFilters = new URL(localizedStatusRequest.url()).searchParams.get('filters') ?? ''
  expect(localizedStatusFilters).toContain('"value":"Closed"')
  expect(localizedStatusFilters).toContain('"value":"Draft"')
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  await expect(page.getByText('状态：未审核')).toHaveCount(0)
  // Given 快速搜索和高级筛选共生效五条条件，When 查看筛选按钮，Then 显示统一条件数量并提供一键清除。
  const filterButton = page.getByRole('button', { name: '筛选', exact: true })
  await expect(filterButton).toContainText('5')
  const clearAllResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && !url.searchParams.has('filters')
  })
  await page.getByRole('button', { name: '清除所有筛选条件' }).click()
  await clearAllResponse
  await expect(filterButton).not.toContainText('5')

  // Given 当前列表按默认最后更新时间排序，When 点击采购日期表头，Then 服务端收到升序排序请求。
  const sortedResponse = page.waitForResponse(response =>
    response.url().includes('sortField=order_date') && response.url().includes('sortDirection=asc'))
  await liveGridRegion.getByRole('button', { name: '采购日期', exact: true }).click()
  await sortedResponse
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list.png', fullPage: true })

  // Given 列表可能包含其他测试遗留的历史记录，When 重新按当前供应商快速搜索，Then 目标订单进入当前页。
  const supplierQuickSearch = page.getByRole('combobox', { name: '供应商' })
  // 清空后重新输入，确保即使输入框保留了旧显示文本，也会触发新的关联搜索。
  await supplierQuickSearch.fill('')
  const supplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await supplierQuickSearch.fill(supplierName)
  const supplierSearchResult = await supplierSearchResponse
  expect(supplierSearchResult.ok()).toBeTruthy()
  const supplierSearchData = await supplierSearchResult.json() as { items: Array<{ label: string }> }
  expect(supplierSearchData.items.some(option => option.label === supplierName)).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  const targetSupplierResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('option', { name: supplierName }).click()
  await targetSupplierResponse
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)

  // Given 列表中的目标采购订单，When 打开并返回列表，Then 搜索与筛选状态由工作区恢复。
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.getByTestId('document-edit').click()
  const saveButton = page.getByTestId('document-save')
  // 先编辑字段使表单进入 dirty 状态；干净表单禁用保存按钮是正常的防误操作行为。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-03')
  await expect(saveButton).toBeEnabled()

  // Given 已加载且有未保存修改的未审核单据，When 另一个请求先更新版本，Then 当前表单提交旧版本必须提示乐观锁冲突。
  const beforeConflict = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  const originalLine = (beforeConflict.items as Record<string, unknown>[])[0]!
  const originalVersion = Number(beforeConflict.version)
  expect(originalVersion).toBeGreaterThan(0)
  const concurrent = await request.put(api + '/api/v1/documents/purchase_order/' + orderId, {
    data: {
      version: originalVersion,
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-04',
      items: [{
        id: originalLine.id,
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(concurrent.ok()).toBeTruthy()
  expect(Number((await concurrent.json()).version)).toBe(originalVersion + 1)
  await saveButton.click()
  await expect(page.getByText('这张采购订单已被其他用户修改。请重新加载最新版本后再继续。')).toBeVisible()
  await page.getByRole('button', { name: '重新加载最新版本' }).click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-04')
  await page.getByRole('button', { name: '编辑', exact: true }).click()

  // Given 已重新加载服务端最新版本，When 再次修改并保存，Then 新版本应成功持久化。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-05')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  const updated = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(updated.version).toBe(originalVersion + 2)
  expect(updated.order_date).toBe('2026-12-05')

  // Given 列表仍保留快速搜索与已应用筛选，When 清除筛选，Then 只清空筛选条件而保留快速搜索。
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')

  // Given 当前供应商快速搜索与表头排序已生效，When 再应用状态筛选，Then 刷新必须完整保留搜索、筛选、排序和页码。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '未审核')
  await page.getByRole('button', { name: '应用筛选' }).click()
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')
  const refreshWithQuery = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('sortField') === 'order_date' &&
      url.searchParams.get('sortDirection') === 'asc' &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"status"') && filters.includes('Draft')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshWithQuery

  // Given 当前页有两条符合条件的采购订单，When 选中其中一条并导出已选记录，Then XLSX 工作簿只能包含表头和这一条记录。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const selectedExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /导出已选记录（1）/ }).click()
  const selectedDownload = await selectedExport
  expect(selectedDownload.suggestedFilename()).toBe('purchase_order-selected.xlsx')
  const selectedXlsx = await readFile((await selectedDownload.path())!)
  const selectedWorkbook = selectedXlsx.toString('utf8')
  expect(selectedXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(selectedWorkbook).toContain('xl/worksheets/sheet1.xml')
  expect(selectedWorkbook.match(/<row r=/g)).toHaveLength(2)
  expect(selectedWorkbook).toContain(supplierName)

  // Given 已选记录导出完成，When 导出当前页，Then XLSX 工作簿应包含当前页两条记录而非仅选中行。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const pageExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出当前页' }).click()
  const pageDownload = await pageExport
  expect(pageDownload.suggestedFilename()).toBe('purchase_order-page.xlsx')
  const pageXlsx = await readFile((await pageDownload.path())!)
  const pageWorkbook = pageXlsx.toString('utf8')
  expect(pageXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(pageWorkbook.match(/<row r=/g)).toHaveLength(3)
  expect(pageWorkbook.match(new RegExp(supplierName, 'g'))).toHaveLength(2)

  // Given 快速搜索输入框位于更多菜单之外，When 点击更多菜单外的快速搜索输入框，Then 菜单应关闭且输入值保持不变。
  const outsideMenuTarget = await page.locator('input[aria-label="采购日期"]').boundingBox()
  expect(outsideMenuTarget).not.toBeNull()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await page.mouse.click(
    outsideMenuTarget!.x + outsideMenuTarget!.width / 2,
    outsideMenuTarget!.y + outsideMenuTarget!.height / 2,
  )
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)

  // Given 快速搜索、筛选和排序均已设置，When 选择更多菜单中的清除查询条件，Then 所有查询条件清空并回到第一页。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const clearQueryResponses: string[] = []
  const captureClearQueryResponse = (response: import('@playwright/test').Response) => {
    const url = new URL(response.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null) {
      clearQueryResponses.push(response.url())
    }
  }
  page.on('response', captureClearQueryResponse)
  const clearQueryResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null
  })
  await page.getByRole('menuitem', { name: '清除查询条件' }).click()
  await clearQueryResponse
  await page.waitForLoadState('networkidle')
  page.off('response', captureClearQueryResponse)
  expect(clearQueryResponses).toHaveLength(1)
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue('')
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '更多' })).toBeVisible()
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '新建' })).toBeVisible()

  // Given 当前采购订单列表有数据，When 将日期筛选为不存在的日期，Then 显示区别于真正空列表的无搜索结果状态。
  const noSearchResults = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      (url.searchParams.get('filters') ?? '').includes('1900-01-01')
  })
  await page.locator('input[aria-label="采购日期"]').fill('1900-01-01')
  await noSearchResults
  await expect(page.getByRole('status').filter({ hasText: '未找到匹配记录' })).toBeVisible()
  await expect(page.getByRole('button', { name: '清除搜索条件' })).toBeVisible()
  // Given 日期输入框聚焦后打开日历浮层。
  // When 用户先按 Escape 关闭日历。
  // Then 点击清除搜索条件时不再被日期浮层拦截。
  const purchaseDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(purchaseDateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(purchaseDateCalendar).toBeHidden()
  await page.getByRole('button', { name: '清除搜索条件' }).click()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()

  // Given Supplier Metadata 未声明 views.list.quickFilters，When 打开供应商列表，Then 不应出现快速搜索控件。
  const supplierMetadataResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/metadata/supplier'))
  const supplierListResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier'))
  await page.goto('/developer/lists/supplier')
  await Promise.all([supplierMetadataResponse, supplierListResponse])
  const supplierToolbar = page.getByRole('button', { name: '新建' }).locator('xpath=ancestor::header[1]')
  await expect(supplierToolbar.locator('input, [role="combobox"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '筛选', exact: true })).toBeVisible()

  // Given 列表切换到 Pad 竖屏，When 检查顶部和底部工具栏，Then 筛选、更多、新建仍在顶部，底栏只有导出、刷新并保持单行。
  await page.setViewportSize({ width: 768, height: 900 })
  const narrowQuickSearch = page.getByTestId('list-quick-search')
  const narrowToolbar = page.getByTestId('list-toolbar-actions')
  const narrowQuickBounds = await narrowQuickSearch.boundingBox()
  const narrowToolbarBounds = await narrowToolbar.boundingBox()
  const narrowWorkspaceBounds = await page.locator('.workspace-main').boundingBox()
  expect(narrowQuickBounds).not.toBeNull()
  expect(narrowToolbarBounds).not.toBeNull()
  expect(narrowWorkspaceBounds).not.toBeNull()
  expect(Math.abs(narrowQuickBounds!.y - narrowToolbarBounds!.y)).toBeLessThan(2)
  expect(narrowQuickBounds!.x + narrowQuickBounds!.width).toBeLessThanOrEqual(narrowToolbarBounds!.x + 1)
  expect(narrowToolbarBounds!.x + narrowToolbarBounds!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width)

  const narrowTopActions = page.getByTestId('list-toolbar-actions')
  await expect(narrowTopActions.getByRole('button', { name: '筛选' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '更多' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '新建' })).toBeVisible()
  const narrowFooterActions = page.getByTestId('list-footer-actions')
  const narrowButtonBounds = await Promise.all(['导出', '刷新'].map(async label =>
    narrowFooterActions.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(narrowButtonBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < narrowButtonBounds.length; index++) {
    const firstCenter = narrowButtonBounds[0]!.y + narrowButtonBounds[0]!.height / 2
    const currentCenter = narrowButtonBounds[index]!.y + narrowButtonBounds[index]!.height / 2
    expect(Math.abs(currentCenter - firstCenter)).toBeLessThan(3)
    expect(narrowButtonBounds[index]!.x).toBeGreaterThan(narrowButtonBounds[index - 1]!.x)
  }
  expect(narrowButtonBounds[1]!.x + narrowButtonBounds[1]!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width + 1)


  // Given 供应商列表正常加载，When 服务端返回空集合，Then 显示真正的无数据状态而非无搜索结果。
  await page.setViewportSize({ width: 1280, height: 900 })
  const supplierListRoute = '**/api/v1/documents/supplier*'
  await page.route(supplierListRoute, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 }),
  }))
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: '暂无数据' })).toBeVisible()
  await expect(page.getByText('未找到匹配记录')).toHaveCount(0)
  await page.unroute(supplierListRoute)

  // Given 列表服务暂时不可用，When 加载失败，Then 显示错误状态和可执行的重试操作。
  await page.route(supplierListRoute, route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: '测试用服务暂不可用' }),
  }))
  await page.reload()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
  await page.unroute(supplierListRoute)
  const retryResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier') &&
    response.ok(),
  )
  await page.getByRole('button', { name: '重试' }).click()
  await retryResponse
  // Then 重试恢复真实 API 后应重新显示服务端记录，并清除加载错误。
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toHaveCount(0)

})

test('真实 PostgreSQL API：删除单据需版本匹配并级联删除明细', async ({ request }) => {
  // Given 独立的供应商、物料和含一条明细的采购订单，When 执行删除链路，Then 真实 PostgreSQL 数据必须遵守版本保护和明细级联规则。
  const suffix = randomUUID().replaceAll('-', '')
  const supplierResponse = await request.post(api + '/api/v1/documents/supplier', {
    data: {
      supplier_code: 'LUI-DELETE-' + suffix,
      supplier_name: 'Delete Test Supplier ' + suffix,
      status: 'Active',
    },
  })
  expect(supplierResponse.ok()).toBeTruthy()
  const supplier = await supplierResponse.json() as { id: string }

  const itemResponse = await request.post(api + '/api/v1/documents/item', {
    data: {
      item_code: 'LUI-DELETE-' + suffix,
      item_name: 'Delete Test Item ' + suffix,
      item_type: 'Raw Material',
      description: 'Document delete integration test',
    },
  })
  expect(itemResponse.ok()).toBeTruthy()
  const item = await itemResponse.json() as { id: string }

  const createResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-22',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(createResponse.ok()).toBeTruthy()
  const created = await createResponse.json() as { id: string; version: number }
  expect(created.id).toBeTruthy()

  // Then 真实数据库中确实存在一条子表明细，为后续验证数据库 ON DELETE CASCADE 提供前置条件。
  const getCreated = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(getCreated.ok()).toBeTruthy()
  const original = await getCreated.json() as {
    version: number
    supplier: string
    currency: string
    items: Array<{ id: string; item: string; unit: string; quantity: number; unit_price: number }>
  }
  expect(original.items).toHaveLength(1)
  expect(original.items[0]?.id).toBeTruthy()

  // Given 单据已更新到新版本，When 客户端仍使用旧版本删除，Then Runtime / PostgreSQL 必须拒绝并保留父单据及明细。
  const updateResponse = await request.put(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: {
      version: original.version,
      supplier: original.supplier,
      currency: original.currency,
      order_date: '2026-12-23',
      items: [{
        id: original.items[0]!.id,
        item: original.items[0]!.item,
        unit: original.items[0]!.unit,
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(updateResponse.ok()).toBeTruthy()
  const updated = await updateResponse.json() as { version: number }
  expect(updated.version).toBe(original.version + 1)

  const staleDelete = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: original.version },
  })
  expect(staleDelete.status()).toBe(409)
  const conflict = await staleDelete.json() as { code: string }
  expect(conflict.code).toBe('VERSION_CONFLICT')
  const retainedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(retainedResponse.ok()).toBeTruthy()
  const retained = await retainedResponse.json() as { version: number; items: unknown[] }
  expect(retained.version).toBe(updated.version)
  expect(retained.items).toHaveLength(1)

  // When 使用最新版本删除，Then DocumentRoutes 返回 204，且父记录删除成功（数据库外键负责级联删除子表明细）。
  const deleteResponse = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: updated.version },
  })
  expect(deleteResponse.status()).toBe(204)
  const deletedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(deletedResponse.status()).toBe(404)
})


test('通用档案表单仅保留标题，不重复显示顶部编号和状态', async ({ page, request }) => {
  const suffix = randomUUID().replaceAll('-', '')
  const supplierCode = 'UI-HEADER-' + suffix
  const supplierName = 'Header Test Supplier ' + suffix

  // Given 创建一条包含编号和状态的供应商档案。
  const response = await request.post(api + '/api/v1/documents/supplier', {
    data: { supplier_code: supplierCode, supplier_name: supplierName, status: 'Active' },
  })
  expect(response.ok()).toBeTruthy()
  const supplier = await response.json() as { id: string }

  // When 打开不使用 columns 分组的供应商通用表单。
  await page.goto('/developer/documents/supplier/' + supplier.id)
  const form = page.getByTestId('document-form')
  // Then 表单不再额外重复显示 DocType 名称；统一使用基本信息分组标题和右侧编辑操作。
  await expect(form.getByRole('heading', { level: 1 })).toHaveCount(0)
  await expect(form.getByRole('heading', { level: 2, name: '基本信息' })).toBeVisible()
  await expect(form.getByTestId('document-edit')).toBeVisible()
  await expect(form.getByRole('combobox', { name: '状态' })).toBeVisible()
  await expect(form.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
})
))
    await supplierTab.close()
  }
  const [supplierReadonlyStyle, contactReadonlyStyle] = await Promise.all([
    supplierInput.evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
    page.getByLabel('联系人', { exact: true }).evaluate(element => {
      const style = getComputedStyle(element)
      return {
        height: style.height,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderRadius: style.borderTopLeftRadius,
        background: style.backgroundColor,
        paddingLeft: style.paddingLeft,
        fontSize: style.fontSize,
      }
    }),
  ])
  expect(supplierReadonlyStyle).toEqual(contactReadonlyStyle)
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  // Given 已保存单据处于只读模式，When 查看日期和关联控件，Then 不显示清除或日历入口。
  await expect(page.getByRole('button', { name: '清除日期' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '清除关联' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开采购日期日历' })).toHaveCount(0)
  await expect(page.getByLabel('联系人', { exact: true })).toHaveValue('采购联系人甲')
  await expect(page.getByLabel('采购员', { exact: true })).toHaveValue('采购员甲')
  await expect(page.getByLabel('付款条件', { exact: true })).toHaveValue('月结 30 天')
  const reloadedStatus = page.getByRole('combobox', { name: '状态' })
  await expect(reloadedStatus).toBeVisible()
  await expect(reloadedStatus).toContainText('未审核')
  await expect(reloadedStatus).toBeDisabled()
  await expect(reloadedStatus.locator('svg')).toHaveCount(0)
  await supplierInput.click()
  await expect(page).toHaveURL(new RegExp('/developer/documents/Supplier/' + supplier.id))
  await expect(page.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
  await page.goBack()
  await expect(supplierInput).toHaveRole('link')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await page.getByTestId('form-more-toggle').click()
  await expect(page.getByLabel('交易方式', { exact: true })).toHaveValue('FOB')
  await expect(page.getByLabel('目的地', { exact: true })).toHaveValue('上海')
  await expect(page.getByLabel('目的港', { exact: true })).toHaveValue('上海港')
  await expect(page.getByLabel('承运人', { exact: true })).toHaveValue('测试承运商')
  await expect(page.getByLabel('供应商订单号', { exact: true })).toHaveValue('SUP-SO-001')
  await expect(page.getByLabel('采购组', { exact: true })).toHaveValue('机械采购组')
  await expect(page.getByLabel('申请人', { exact: true })).toHaveValue('申请人甲')
  await expect(page.getByLabel('汇率', { exact: true })).toHaveValue('7.125')
  await expect(page.getByLabel('语言', { exact: true })).toHaveValue('中文')
  await expect(page.getByLabel('合同日期', { exact: true })).toHaveValue('2026-11-30')
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('测试采购订单备注')

  // Given 采购订单处于编辑模式，When 修改备注并保存，Then 保存后恢复只读状态，不再出现编辑取消操作。
  await page.getByTestId('document-edit').click()
  await expect(page.getByLabel('联系人', { exact: true })).toBeEnabled()
  await expect(supplierInput).toHaveAttribute('role', 'combobox')
  await expect(supplierInput).not.toHaveAttribute('readonly', '')
  // Given 用户重新进入编辑模式，When 检查字段清除入口，Then 有值的可编辑关联和日期字段显示统一清除操作。
  await expect(basicInfoGrid.getByRole('button', { name: '清除关联' })).toHaveCount(2)
  await expect(basicInfoGrid.getByRole('button', { name: '清除日期' })).toHaveCount(2)
  await page.getByLabel('备注', { exact: true }).fill('编辑模式保存的备注')
  await expect(supplierCompositeDisplay).toHaveText(supplierCode + '|' + supplierName)
  await expect(page.getByTestId('document-save')).toHaveText('保存')
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await expect(page.getByLabel('联系人', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('编辑模式保存的备注')
  await expect(page.getByLabel('备注', { exact: true })).toBeDisabled()
  await expect(page.getByTestId('document-cancel-edit')).toHaveCount(0)


  // Given 列表中需要至少两页数据，When 准备独立供应商的订单，Then 分页查询可以覆盖第二页。
  for (let index = 0; index < 21; index++) {
    const pageSupplierResponse = await request.post(api + '/api/v1/documents/supplier', {
      data: {
        supplier_code: 'LUI-PAGE-' + suffix + '-' + index,
        supplier_name: 'List Page Supplier ' + suffix + '-' + index,
        status: 'Active',
      },
    })
    expect(pageSupplierResponse.ok()).toBeTruthy()
    const pageSupplier = await pageSupplierResponse.json() as { id: string }
    const pageOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
      data: {
        supplier: pageSupplier.id,
        currency: '00000000-0000-0000-0000-000000000102',
        order_date: '2026-12-01',
        items: [{
          item: item.id,
          unit: '00000000-0000-0000-0000-000000000104',
          quantity: 1,
          unit_price: 10,
        }],
      },
    })
    expect(pageOrderResponse.ok()).toBeTruthy()
  }

  // Given 列表已有超过一页的记录，When 进入第二页，Then 页码和数据均由服务端分页返回。
  const observedListRequests: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/documents/purchase_order')) observedListRequests.push(request.url())
  })
  const initialListResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('filters') === null
  })
  await page.goto('/developer/lists/purchase_order')
  await initialListResponse
  // Given 列表已完成 Metadata 和首屏数据加载，When Metadata 配置的快速搜索字段显示，Then 各字段独立呈现。
  await expect(page.getByRole('combobox', { name: '供应商' })).toBeVisible()
  await expect(page.locator('input[aria-label="采购日期"]')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '状态', exact: true })).toBeVisible()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()
  // Given 采购订单列表首屏已加载，When 检查表格左侧结构，Then 行号固定在复选框之前。
  await expect(page.locator('thead th').first()).toHaveText('#')
  await expect(page.locator('thead th').nth(1).getByRole('checkbox')).toBeVisible()
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('1')

  // Given 真实 API 列表已渲染采购订单数据，When 检查数值对齐、自定义 renderer 和滚动区域。
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toHaveClass(/text-right/)
  const supplierLink = page.locator('td[data-column-id="supplier"] button').first()
  await expect(supplierLink).toBeVisible()
  // Given 采购订单列表有真实数据，When 点击当前行的供应商 Link，Then 打开对应供应商档案。
  await supplierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/Supplier/')
  await expect(page.getByLabel('供应商名称', { exact: true })).toBeVisible()
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  const supplierTab = workspaceTabs.locator('.workspace-tab[aria-current="page"]')
  await expect(supplierTab).toBeVisible()
  await expect(supplierTab).toContainText('供应商 · ')
  expect(await supplierTab.innerText()).not.toContain('属性')

  // Given 供应商档案已打开，When 浏览器返回，Then 原采购订单列表仍可继续操作。
  await page.goBack()
  await expect(page.locator('td[data-column-id="supplier"] button').first()).toBeVisible()

  // Given 采购订单列表有真实数据，When 用户勾选第一条订单，Then 已选数量与当前行复选框同步。
  const listPaginationBeforeSwitch = page.getByTestId('list-pagination')
  const selectedBeforeTabSwitch = page.getByRole('checkbox', { name: '选择第 1 行' })
  await selectedBeforeTabSwitch.check()
  await expect(listPaginationBeforeSwitch).toContainText('已选 1 条')

  // Given 采购订单列表有真实数据，When 点击采购订单业务编号，Then 打开当前采购订单；日期等普通字段不导航。
  const identifierLink = page.locator('td[data-column-id="purchase_order_no"] button').first()
  await expect(identifierLink).toBeVisible()
  const visibleOrderNumber = (await identifierLink.innerText()).trim()
  await expect(page.locator('td[data-column-id="order_date"] button')).toHaveCount(0)
  await identifierLink.click()
  await expect.poll(() => new URL(page.url()).pathname).toContain('/developer/documents/purchase_order/')
  await expect(page.getByLabel('采购订单编号', { exact: true })).toHaveValue(visibleOrderNumber)
  const purchaseOrderTab = page.getByRole('navigation', { name: '工作区标签' })
    .locator('.workspace-tab-item').filter({ hasText: visibleOrderNumber }).locator('.workspace-tab')
  await expect(purchaseOrderTab).toHaveText(`${visibleOrderNumber}属性`)

  // Given 当前采购订单已打开且列表之前勾选了一条记录，When 用户在工作区标签栏切回采购订单列表。
  const purchaseListTab = workspaceTabs.getByRole('button', { name: '采购订单', exact: true })
  await expect(purchaseListTab).toBeVisible()
  const firstListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/developer/lists/purchase_order')
  await firstListReloadAfterTabSwitch
  await expect(page.locator('td[data-column-id="purchase_order_no"] button').first()).toBeVisible()

  // Then 相同业务记录仍保持勾选，分页摘要仍显示一条已选记录，而不是因重新请求同一页被清空。
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  // When 再次切到单据标签并切回列表，Then 选择状态仍然跟随记录 ID 稳定恢复。
  await purchaseOrderTab.click()
  await expect(page.getByTestId('document-form')).toBeVisible()
  const secondListReloadAfterTabSwitch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' && url.pathname.endsWith('/api/v1/documents/purchase_order')
  })
  await purchaseListTab.click()
  await secondListReloadAfterTabSwitch
  await expect(page.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked()
  await expect(page.getByTestId('list-pagination')).toContainText('已选 1 条')

  const liveGridRegion = page.getByTestId('data-grid-scroll-region')
  await expect(liveGridRegion).toBeVisible()
  await expect(liveGridRegion.locator('thead th').first()).toHaveCSS('position', 'sticky')

  // Given 桌面或 Pad 触屏设备，When 检查列宽手柄的真实命中区域。
  const liveResizeHandle = page.locator('.column-resize-handle').first()
  await expect(liveResizeHandle).toBeVisible()
  const isCoarsePointer = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  await expect(liveResizeHandle).toHaveCSS('width', isCoarsePointer ? '40px' : '12px')
  // Given Pad 没有稳定 Hover 状态，When 显示列宽调整手柄，Then 触屏设备仍应看到可操作的视觉分隔线。
  const resizeIndicatorOpacity = await liveResizeHandle.evaluate(element => getComputedStyle(element, '::after').opacity)
  expect(resizeIndicatorOpacity).toBe(isCoarsePointer ? '1' : '0')
  const originalColumnWidth = Number(await liveResizeHandle.getAttribute('aria-valuenow'))
  await liveResizeHandle.focus()
  await page.keyboard.press('ArrowRight')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth + 16))
  await page.keyboard.press('ArrowLeft')
  await expect(liveResizeHandle).toHaveAttribute('aria-valuenow', String(originalColumnWidth))

  // Given 桌面列表有三项 Metadata 快速搜索，When 切换到 Pad 竖屏宽度，Then 仅快速筛选区换行，右侧筛选入口固定在顶端。
  const desktopViewport = page.viewportSize()
  if (!desktopViewport) throw new Error('浏览器视口尺寸不可用')
  await page.setViewportSize({ width: 768, height: 1024 })
  if (isCoarsePointer) {
    // Then Pad 竖屏下表格仍保留业务列宽，通过横向滚动访问最右侧关键字段。
    const padGridDimensions = await liveGridRegion.evaluate(element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }))
    expect(padGridDimensions.scrollWidth).toBeGreaterThan(padGridDimensions.clientWidth)
    await liveGridRegion.evaluate(element => { element.scrollLeft = element.scrollWidth })
    await expect.poll(() => liveGridRegion.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await expect(page.locator('td[data-column-id="total_amount"]').first()).toBeInViewport()
  }
  const quickSearchRegion = page.getByTestId('list-quick-search')
  const toolbarRegion = page.getByTestId('list-toolbar-actions')
  await expect(quickSearchRegion).toBeVisible()
  await expect(toolbarRegion).toBeVisible()
  // Then 快速搜索只使用 placeholder 与 aria 名称，不额外渲染可见字段标签。
  await expect(quickSearchRegion.locator('label')).toHaveCount(0)
  const padSearchBounds = await quickSearchRegion.boundingBox()
  const padToolbarBounds = await toolbarRegion.boundingBox()
  const padQuickFields = await Promise.all([
    page.getByRole('combobox', { name: '供应商' }).boundingBox().then(bounds => ({ label: '供应商', bounds })),
    page.locator('input[aria-label="采购日期"]').locator('..').boundingBox().then(bounds => ({ label: '采购日期', bounds })),
    quickSearchRegion.getByRole('combobox', { name: '状态', exact: true }).boundingBox().then(bounds => ({ label: '状态', bounds })),
  ])
  console.log('[Pad quick-search field bounds]', JSON.stringify(padQuickFields))
  expect(padSearchBounds).not.toBeNull()
  expect(padToolbarBounds).not.toBeNull()
  expect(Math.abs(padToolbarBounds!.y - padSearchBounds!.y)).toBeLessThan(2)
  expect(padSearchBounds!.x + padSearchBounds!.width).toBeLessThanOrEqual(padToolbarBounds!.x + 1)
  expect(padToolbarBounds!.x + padToolbarBounds!.width).toBeLessThanOrEqual(768)
  for (const field of padQuickFields) {
    expect(field.bounds, field.label + ' 快速搜索控件').not.toBeNull()
    expect(field.bounds!.width, field.label + ' 快速搜索控件宽度').toBeGreaterThanOrEqual(140)
    expect(field.bounds!.x, field.label + ' 快速搜索控件左边界').toBeGreaterThanOrEqual(0)
    expect(field.bounds!.x + field.bounds!.width, field.label + ' 快速搜索控件右边界').toBeLessThanOrEqual(768)
  }
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list-pad-portrait.png', fullPage: true })

  // Given Pad 竖屏列表表格存在横向溢出，When 用户聚焦滚动区域，Then 可通过键盘访问并看到滚动提示。
  const gridRegion = page.getByRole('region', { name: '数据表格，可横向滚动查看全部字段' })
  await expect(gridRegion).toBeVisible()
  await expect(gridRegion).toHaveAttribute('tabindex', '0')
  await expect.poll(() => gridRegion.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  // Given 前面的触屏命中测试可能已滚动到表格右侧，When 验证初始提示，Then 先回到最左侧确保提示状态一致。
  await gridRegion.evaluate(element => { element.scrollLeft = 0 })
  await expect.poll(() => gridRegion.evaluate(element => element.scrollLeft)).toBe(0)
  await expect(page.getByText('可横向滚动查看全部字段')).toBeVisible()
  await gridRegion.focus()
  await expect(gridRegion).toBeFocused()

  // When 用户滚动到表格最右侧，Then 固定选择列仍贴合滚动区域左边缘，滚动提示同步告知可向左返回。
  const gridBounds = await gridRegion.boundingBox()
  expect(gridBounds).not.toBeNull()
  await gridRegion.hover()
  const initialHorizontalScroll = await gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
  })
  expect(initialHorizontalScroll.max).toBeGreaterThan(0)
  // 将指针固定在冻结行号单元格；普通文本单元格可能触发 Tooltip 并截获后续滚轮事件。
  const wheelTarget = gridRegion.locator('tbody tr').first().locator('td').first()
  // 发送多次真实水平滚轮输入；个别输入可能被浏览器合并或忽略，不以单次滚动是否推进作为失败条件。
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const currentScroll = await gridRegion.evaluate(element => {
      const style = getComputedStyle(element)
      const scrollportWidth = element.offsetWidth -
        (Number.parseFloat(style.borderLeftWidth) || 0) -
        (Number.parseFloat(style.borderRightWidth) || 0)
      return { left: element.scrollLeft, max: element.scrollWidth - scrollportWidth }
    })
    if (currentScroll.left >= currentScroll.max - 1) break
    await wheelTarget.hover()
    await page.mouse.wheel(1200, 0)
    await page.waitForTimeout(100)
  }
  // 最终仍必须真实抵达滚动容器右边界；不以 scrollLeft > 0 代替最右端验收。
  await expect.poll(() => gridRegion.evaluate(element => {
    const style = getComputedStyle(element)
    const scrollportWidth = element.offsetWidth -
      (Number.parseFloat(style.borderLeftWidth) || 0) -
      (Number.parseFloat(style.borderRightWidth) || 0)
    return element.scrollLeft + scrollportWidth >= element.scrollWidth - 1
  }), { interval: 50, timeout: 5_000 }).toBe(true)
  const selectionCellBounds = await gridRegion.locator('tbody tr').first().locator('td').first().boundingBox()
  expect(selectionCellBounds).not.toBeNull()
  expect(Math.abs(selectionCellBounds!.x - gridBounds!.x - 1)).toBeLessThan(3)
  await expect.poll(() => page.getByText('已到最右侧，可向左滚动查看').count()).toBe(1)
  // Then 最右侧业务字段必须实际进入视口，而不是仅有非零滚动偏移。
  await expect(page.locator('th[data-column-id="total_amount"]').first()).toBeInViewport()

  await page.setViewportSize(desktopViewport)

  // Given 采购订单列表已加载，When 核对控件与表格尺寸，Then 实际渲染高度必须与共享 Design Tokens 一致。
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  // Given 采购订单包含日期和金额字段，When 列表渲染，Then 日期居中、金额右对齐且数字等宽。
  const orderDateCell = page.locator('td[data-column-id="order_date"]').first()
  const totalAmountCell = page.locator('td[data-column-id="total_amount"]').first()
  await expect(page.locator('th[data-column-id="order_date"]')).toHaveClass(/text-center/)
  await expect(orderDateCell).toHaveClass(/text-center/)
  await expect(page.locator('th[data-column-id="total_amount"]')).toHaveClass(/text-right/)
  await expect(totalAmountCell).toHaveClass(/text-right/)
  expect(await orderDateCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  expect(await totalAmountCell.locator('div').evaluate(element => getComputedStyle(element).fontVariantNumeric)).toBe('tabular-nums')
  const renderedHeights = await page.evaluate(() => ({
    input: getComputedStyle(document.querySelector('input[aria-label="采购日期"]')!).height,
    smallButton: getComputedStyle(document.querySelector('.ztx-button')!).height,
    filterButton: getComputedStyle(document.querySelector('button[aria-label="筛选"]')!).height,
    refreshButton: getComputedStyle(document.querySelector('button[aria-label="刷新"]')!).height,
    tableHeader: getComputedStyle(document.querySelector('thead tr')!).height,
    tableRow: Number.parseFloat(getComputedStyle(document.querySelector('tbody tr')!).height),
  }))
  const { tableRow, ...exactHeights } = renderedHeights
  // Pad 触屏设备采用 40px 触控目标；桌面端保持紧凑尺寸。
  expect(exactHeights).toMatchObject(isCoarsePointer ? {
    input: '40px',
    smallButton: '40px',
    filterButton: '40px',
    refreshButton: '40px',
  } : {
    input: '32px',
    smallButton: '28px',
    filterButton: '30px',
    refreshButton: '32px',
  })
  // DataGrid 在 coarse-pointer 下使用 40px 表头 / 行高；桌面保持 36px / 32px，边框与设备像素比允许 1px 误差。
  const expectedGridHeader = isCoarsePointer ? 40 : 36
  const expectedGridRow = isCoarsePointer ? 40 : 32
  expect(Math.abs(Number.parseFloat(exactHeights.tableHeader) - expectedGridHeader)).toBeLessThanOrEqual(1)
  expect(Math.abs(tableRow - expectedGridRow)).toBeLessThanOrEqual(1)
  // 通过日期快速搜索验证 21 条记录分页，条件必须作为结构化 filters 发送到服务端。
  const dateQuickInput = page.locator('input[aria-label="采购日期"]')
  await expect(dateQuickInput).toHaveAttribute('placeholder', '采购日期')
  // Given 快速搜索日期控件已显示，When 聚焦输入框，Then 必须使用 ZTX 主题焦点样式而非浏览器默认黑色轮廓。
  await expectSoftDatePickerFocus(page, dateQuickInput)
  await dateQuickInput.blur()
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await dateQuickInput.focus()
  await dateQuickInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })
  await dateQuickInput.blur()
  // Given 日期快速搜索为空，When 用户输入日期并按 Enter，Then 浏览器应真实发出结构化服务端查询请求。
  const dateFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  const dateFilterResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('order_date') && filters.includes('2026-12-01')
  }, { timeout: 10_000 })
  // Given 日期快速搜索控件已显示，When 用户输入日期并按 Enter，Then 通过公开 v-model 事件立即触发服务端查询。
  await dateQuickInput.fill('2026-12-01')
  await dateQuickInput.press('Enter')
  const observedDateRequest = await dateFilterRequest
  const dateQuery = new URL(observedDateRequest.url()).searchParams
  expect(dateQuery.get('filters')).toContain('"field":"order_date"')
  expect(dateQuery.get('filters')).toContain('"value":"2026-12-01"')
  const dateFilterResponse = await dateFilterResponsePromise
  const dateFilterResult = await dateFilterResponse.json() as { total: number }
  // Given Playwright 失败重试可能保留上一次已提交的数据，When 按本测试日期查询，Then 至少应命中本轮创建的 21 张订单，并以 API 总数核对界面分页信息。
  expect(dateFilterResult.total, '日期筛选至少应命中本轮创建的 21 张订单').toBeGreaterThanOrEqual(21)
  await expect(page.getByTestId('list-pagination')).toContainText(dateFilterResult.total + ' 条记录')

  // Given 日期快速搜索已应用，When 清空单个字段，Then 应立即发送不含该字段的查询并回到第一页。
  const clearedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('page') === '1'
  })
  await dateQuickInput.fill('')
  await clearedDateResponse

  // Given 日期快速搜索已清空，When 输入值后不按 Enter，Then 防抖到期后仍应自动发起服务端查询。
  const debouncedDateResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"order_date"') &&
      filters.includes('"value":"2026-12-01"')
  })
  await dateQuickInput.fill('2026-12-01')
  await debouncedDateResponse
  console.log('Observed purchase-order list requests:', observedListRequests)
  const pagination = page.getByRole('navigation', { name: '列表分页' })
  await expect(pagination).toBeVisible()
  await expect(pagination).toContainText(dateFilterResult.total + ' 条记录')
  // Given 当前页有可选记录，When 勾选一行，Then 分页摘要和导出菜单显示相同的已选数量。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await expect(pagination).toContainText('已选 1 条')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /导出已选记录（1）/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '第 2 页' })).toBeVisible()
  const pageTwoResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/documents/purchase_order?') && response.url().includes('page=2'))
  await page.getByRole('button', { name: '第 2 页' }).click()
  await pageTwoResponse
  await expect(pagination).toContainText('已选 0 条')
  await expect(page.getByRole('button', { name: '第 2 页' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')
  await expect(page.getByRole('row')).toHaveCount(Math.min(20, dateFilterResult.total - 20) + 1)

  // Given 用户位于筛选结果第 2 页，When 导出全部查询结果，Then 使用 pageSize=0 请求完整结果且不改变当前分页。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const allQueryExportMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allQueryExportMenu).toBeVisible()
  const allQueryExportResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"') &&
      (url.searchParams.get('filters') ?? '').includes('"value":"2026-12-01"')
  })
  const allQueryExportDownloadPromise = page.waitForEvent('download')
  await allQueryExportMenu.click()
  const allQueryExportResponse = await allQueryExportResponsePromise
  expect(allQueryExportResponse.ok()).toBeTruthy()
  const allQueryExportData = await allQueryExportResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allQueryExportData.pageSize).toBe(0)
  expect(allQueryExportData.total).toBe(dateFilterResult.total)
  expect(allQueryExportData.items).toHaveLength(dateFilterResult.total)
  const allQueryExportDownload = await allQueryExportDownloadPromise
  expect(allQueryExportDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const allQueryExportXlsx = await readFile((await allQueryExportDownload.path())!)
  const allQueryExportWorkbook = allQueryExportXlsx.toString('utf8')
  expect(allQueryExportXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(allQueryExportWorkbook.match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)
  await expect(pagination).toContainText(`第 2 / ${Math.ceil(dateFilterResult.total / 20)} 页`)
  await expect(page.locator('tbody tr')).toHaveCount(Math.min(20, dateFilterResult.total - 20))
  await expect(page.locator('tbody tr').first().locator('td').first()).toHaveText('21')

  // Given 日期筛选结果进入第 2 页，When 从每页条数下拉框选择“全部”，Then PostgreSQL API 返回全部匹配记录。
  const pageSizeSelect = pagination.getByRole('combobox', { name: '每页条数' })
  await expect(pageSizeSelect).toHaveText('20/页')
  const allRowsResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '0' &&
      (url.searchParams.get('filters') ?? '').includes('"field":"order_date"')
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '全部', exact: true }).click()
  const allRowsResponse = await allRowsResponsePromise
  const allRowsResult = await allRowsResponse.json() as {
    items: unknown[]
    total: number
    pageSize: number
  }
  expect(allRowsResult.pageSize).toBe(0)
  expect(allRowsResult.total).toBe(dateFilterResult.total)
  expect(allRowsResult.items).toHaveLength(dateFilterResult.total)
  await expect(pagination).toContainText('第 1 / 1 页')
  // Then 无本地分页的 DataGrid 必须把服务端返回的所有匹配记录全部渲染出来。
  await expect(page.locator('tbody tr')).toHaveCount(dateFilterResult.total)

  // Then 分页本身已切换为“全部”时，不重复展示“导出当前页”，但保留全部查询结果入口。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toHaveCount(0)
  const allLoadedRowsMenu = page.getByRole('menuitem', { name: `导出全部查询结果（${dateFilterResult.total}）` })
  await expect(allLoadedRowsMenu).toBeVisible()
  // Given 分页器已加载全部结果，When 导出全部查询结果，Then 直接复用页面数据，不重复请求 pageSize=0。
  const redundantAllExportRequests: string[] = []
  const captureRedundantAllExportRequest = (request: import('@playwright/test').Request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') && url.searchParams.get('pageSize') === '0') {
      redundantAllExportRequests.push(request.url())
    }
  }
  page.on('request', captureRedundantAllExportRequest)
  const loadedRowsDownloadPromise = page.waitForEvent('download')
  await allLoadedRowsMenu.click()
  const loadedRowsDownload = await loadedRowsDownloadPromise
  page.off('request', captureRedundantAllExportRequest)
  expect(redundantAllExportRequests).toHaveLength(0)
  expect(loadedRowsDownload.suggestedFilename()).toBe('purchase_order-all.xlsx')
  const loadedRowsXlsx = await readFile((await loadedRowsDownload.path())!)
  expect(loadedRowsXlsx.toString('utf8').match(/<row r=/g)).toHaveLength(dateFilterResult.total + 1)

  // Given 全部记录已验证，When 恢复每页 20 条并回到第 2 页，Then 后续刷新测试仍保持原有场景。
  const restorePageSizeResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('pageSize') === '20'
  })
  await pageSizeSelect.click()
  await page.getByRole('option', { name: '20/页', exact: true }).click()
  await restorePageSizeResponse
  const restoredPageTwoResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2'
  })
  await page.getByRole('button', { name: '第 2 页' }).click()
  await restoredPageTwoResponse

  // Given 分页区已显示，When 检查桌面与 Pad 实际布局，Then 页码按钮符合设备触控尺寸。
  const paginationBounds = await pagination.boundingBox()
  const pageNumberBounds = await page.getByRole('button', { name: '第 2 页' }).boundingBox()
  expect(paginationBounds).not.toBeNull()
  expect(pageNumberBounds).not.toBeNull()
  if (isCoarsePointer) {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(40)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(40)
  } else {
    expect(pageNumberBounds!.width).toBeGreaterThanOrEqual(32)
    expect(pageNumberBounds!.height).toBeGreaterThanOrEqual(32)
  }

  // Given 快速搜索与原有顶部操作同时呈现，When 检查顶部工具栏，Then 筛选、更多、新建仍在右侧，快速筛选区可独立换行。
  const searchBounds = await page.locator('input[aria-label="采购日期"]').boundingBox()
  const quickSearchBounds = await page.getByTestId('list-quick-search').boundingBox()
  const toolbarBounds = await page.getByTestId('list-toolbar-actions').boundingBox()
  const filterBounds = await page.getByRole('button', { name: '筛选', exact: true }).boundingBox()
  expect(searchBounds).not.toBeNull()
  expect(quickSearchBounds).not.toBeNull()
  expect(toolbarBounds).not.toBeNull()
  expect(filterBounds).not.toBeNull()
  const isPadViewport = await page.evaluate(() => window.innerWidth <= 1200)
  if (isPadViewport) {
    expect(Math.abs(toolbarBounds!.y - quickSearchBounds!.y)).toBeLessThan(2)
    expect(quickSearchBounds!.x + quickSearchBounds!.width).toBeLessThanOrEqual(toolbarBounds!.x + 1)
    const workspaceBounds = await page.locator('.workspace-main').boundingBox()
    expect(workspaceBounds).not.toBeNull()
    expect(toolbarBounds!.x + toolbarBounds!.width).toBeLessThanOrEqual(workspaceBounds!.x + workspaceBounds!.width)
  } else {
    expect(Math.abs(
      (searchBounds!.y + searchBounds!.height / 2) - (filterBounds!.y + filterBounds!.height / 2),
    )).toBeLessThan(3)
    expect(filterBounds!.x).toBeGreaterThan(searchBounds!.x)
  }

  // Given 顶部原有操作与列表底栏操作均已呈现，When 检查按钮位置，Then 筛选、更多、新建留在顶部，只有导出、刷新位于底栏。
  const topActionGroup = page.getByTestId('list-toolbar-actions')
  const topActionBounds = await Promise.all(['筛选', '更多', '新建'].map(async label =>
    topActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(topActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < topActionBounds.length; index++) {
    expect(Math.abs(
      (topActionBounds[index]!.y + topActionBounds[index]!.height / 2) -
        (topActionBounds[0]!.y + topActionBounds[0]!.height / 2),
    )).toBeLessThan(3)
    expect(topActionBounds[index]!.x).toBeGreaterThan(topActionBounds[index - 1]!.x)
  }

  const footerActionGroup = page.getByTestId('list-footer-actions')
  const footerActionBounds = await Promise.all(['导出', '刷新'].map(async label =>
    footerActionGroup.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(footerActionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < footerActionBounds.length; index++) {
    expect(Math.abs(
      (footerActionBounds[index]!.y + footerActionBounds[index]!.height / 2) -
        (footerActionBounds[0]!.y + footerActionBounds[0]!.height / 2),
    )).toBeLessThan(2)
    expect(footerActionBounds[index]!.height).toBe(footerActionBounds[0]!.height)
    expect(footerActionBounds[index]!.x).toBeGreaterThan(footerActionBounds[index - 1]!.x)
  }
  const pagerBounds = await pagination.boundingBox()
  expect(pagerBounds).not.toBeNull()
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeGreaterThanOrEqual(0)
  expect(footerActionBounds[0]!.x - (pagerBounds!.x + pagerBounds!.width)).toBeLessThanOrEqual(12)
  const sharedBounds = await Promise.all([
    page.getByRole('button', { name: '上一页' }).boundingBox(),
    page.getByRole('combobox', { name: '每页条数' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '导出' }).boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).boundingBox(),
  ])
  expect(sharedBounds.every(Boolean)).toBe(true)
  const heights = sharedBounds.map(bounds => bounds!.height)
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
  const centers = sharedBounds.map(bounds => bounds!.y + bounds!.height / 2)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2)
  const icons = await Promise.all([
    footerActionGroup.getByRole('button', { name: '导出' }).locator('svg').boundingBox(),
    footerActionGroup.getByRole('button', { name: '刷新' }).locator('svg').boundingBox(),
  ])
  expect(icons.every(Boolean)).toBe(true)
  expect(Math.abs(icons[0]!.width - icons[1]!.width)).toBeLessThan(1)
  expect(Math.abs(icons[0]!.height - icons[1]!.height)).toBeLessThan(1)
  await expect(footerActionGroup.getByRole('button', { name: '更多' })).toHaveCount(0)
  await expect(footerActionGroup.getByRole('button', { name: '新建' })).toHaveCount(0)
  // Given 导出入口可用，When 打开导出菜单，Then 只有统一入口并显示当前页导出动作。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Given 更多菜单打开，When 查看辅助动作，Then 刷新不在更多菜单中。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /刷新/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Given 当前位于第 2 页，When 点击独立刷新按钮，Then 保留页码和快速搜索条件；Escape 已关闭菜单，无需点击页面中央以免误触表格行。
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeVisible()
  const refreshResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2' &&
      (url.searchParams.get('filters') ?? '').includes('2026-12-01')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshResponse
  // Given 快速搜索输入使用 ZTX 统一输入控件，When 聚焦，Then 使用主题色边框和柔和焦点环，不出现浏览器默认黑色轮廓。
  const quickDateInput = page.locator('input[aria-label="采购日期"]')
  await expect(quickDateInput).toHaveAttribute('placeholder', '采购日期')
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await expectSoftDatePickerFocus(page, quickDateInput)
  await quickDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/quick-search-date-focused.png' })

  // Given 用户选择供应商，When 提交 Link 快速搜索，Then 服务端查询使用关联记录 ID。
  await page.locator('input[aria-label="采购日期"]').fill('')
  const initialSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') && url.searchParams.get('q') === supplierName
  })
  const supplierFocusInput = page.getByRole('combobox', { name: '供应商' })
  await supplierFocusInput.fill(supplierName)
  await expectSoftLinkSelectFocus(supplierFocusInput)
  const linkFocusViewport = page.viewportSize()
  await supplierFocusInput.screenshot({
    path: `artifacts/frontend-visual-captures/link-select-focused-${linkFocusViewport?.width ?? 'unknown'}x${linkFocusViewport?.height ?? 'unknown'}.png`,
  })
  expect((await initialSupplierSearchResponse).ok()).toBeTruthy()
  const linkOptions = page.getByRole('listbox', { name: '关联选项' })
  await expect(linkOptions).toBeVisible()
  const linkOverlayStyle = await linkOptions.evaluate(element => ({
    position: getComputedStyle(element).position,
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(linkOverlayStyle.position).toBe('fixed')
  expect(linkOverlayStyle.zIndex).toBeGreaterThan(10)
  // Then 子级关联候选浮层也必须完整处于视口内，不能被页面边缘或滚动容器裁切。
  const linkOptionsBounds = await linkOptions.boundingBox()
  const linkViewport = page.viewportSize()
  expect(linkOptionsBounds).not.toBeNull()
  expect(linkOptionsBounds!.x).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.y).toBeGreaterThanOrEqual(0)
  expect(linkOptionsBounds!.x + linkOptionsBounds!.width).toBeLessThanOrEqual(linkViewport!.width)
  expect(linkOptionsBounds!.y + linkOptionsBounds!.height).toBeLessThanOrEqual(linkViewport!.height)
  await page.getByRole('option', { name: supplierName }).click()
  const supplierFilterResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('combobox', { name: '供应商' }).press('Enter')
  await supplierFilterResponse
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')

  // Given 供应商 Link 快速搜索已生效，When 同时输入采购日期，Then 两个 Metadata 快速搜索条件以 AND 组合发送给服务端。
  const multiFieldResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"order_date"') && filters.includes('"value":"2026-12-02"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('2026-12-02')
  const multiFieldResult = await (await multiFieldResponse).json() as { total: number }
  expect(multiFieldResult.total).toBe(1)
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  // Given 两字段 AND 查询已验证，When 清空日期字段，Then 后续高级筛选仅保留供应商快速搜索条件。
  const dateClearedResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      !filters.includes('"field":"order_date"')
  })
  await page.locator('input[aria-label="采购日期"]').fill('')
  await dateClearedResponse

  // Given 快速搜索已定位目标供应商，When 再创建同一供应商的另一张日期不同的订单，Then 复杂条件可以区分 AND 与 OR。
  const secondOrderResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-03',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(secondOrderResponse.ok()).toBeTruthy()

  // Given 同一供应商有两张日期不同的订单，When 构建嵌套 AND/OR 条件，Then 只命中满足两个 AND 条件的目标订单。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const filterDialog = page.locator('[role="dialog"][aria-label="筛选条件"]')
  await expect(filterDialog).toBeVisible()
  // Given 初次打开普通筛选面板，When 查看默认内容，Then 直接展示字段、操作符和值控件（文本值或日期值）。
  await expect(page.getByLabel('筛选字段')).toBeVisible()
  await expect(page.getByLabel('筛选操作符')).toBeVisible()
  await expect(page.locator('[aria-label="筛选值"], [aria-label="筛选日期"]').first()).toBeVisible()
  // Given 基础筛选面板已打开，When 保存视觉证据，Then 可直接检查默认紧凑布局与按钮锚点。
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-basic.png', fullPage: true })
  const dialogBounds = await filterDialog.boundingBox()
  expect(dialogBounds).not.toBeNull()
  expect(dialogBounds!.width).toBeLessThanOrEqual(500)
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.y).toBeGreaterThanOrEqual(0)
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const filterOverlayStyle = await filterDialog.evaluate(element => ({
    zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10),
  }))
  expect(filterOverlayStyle.zIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(filterDialog).not.toBeVisible()
  // Given 筛选面板已关闭，When 重新打开后点击面板外的列表页脚，Then 面板应因外部交互关闭。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await page.locator('footer').first().click({ position: { x: 8, y: 8 } })
  await expect(filterDialog).not.toBeVisible()
  // Given 用户再次打开筛选面板，When 继续编辑高级条件，Then 面板状态应可正常恢复。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(filterDialog).toBeVisible()
  await expect(page.getByRole('button', { name: '+ 添加条件组' })).toHaveCount(0)
  await page.getByRole('button', { name: '高级条件' }).click()
  // Given 用户展开高级条件，When 保存视觉证据，Then 可检查 AND/OR 条件组的实际布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  await page.getByTestId('add-root-filter-group').click()
  // Given 默认条件行仍为空，When 转入嵌套条件组验证，Then 删除未填写的占位条件，避免它影响实际查询。
  await page.getByRole('button', { name: '删除条件' }).first().click()
  const nestedGroups = page.getByRole('group', { name: '嵌套筛选条件组' })
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '关闭')
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 1, '供应商')
  await chooseZSelect(page, '筛选操作符', 1, '等于')
  // Given 第二个嵌套条件是 Supplier Link，When 输入供应商名称，Then 只定位该组内真实的 Link combobox，避免与普通枚举 ZSelect 的同名可访问标签混淆。
  const advancedSupplierInput = nestedGroups.nth(0).locator('input[role="combobox"][aria-label="筛选值"]')
  await expect(advancedSupplierInput).toBeVisible()
  const advancedSupplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await advancedSupplierInput.fill(supplierName)
  await expect(advancedSupplierInput).toHaveValue(supplierName)
  expect((await advancedSupplierSearchResponse).ok()).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  await page.getByRole('option', { name: supplierName }).click()
  // 关联选项位于 body Teleport 中，但选择后不能关闭外层筛选面板。
  await expect(filterDialog).toBeVisible()
  await expect(page.getByTestId('add-root-filter-group')).toBeVisible()

  // Given 第一组条件无法匹配当前未审核单据，When 增加第二个 AND 组，Then OR 组合仍能命中目标单据。
  await page.getByTestId('add-root-filter-group').click()
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 2, '采购日期')
  await chooseZSelect(page, '筛选操作符', 2, '等于')
  const advancedDateInput = page.getByLabel('筛选日期', { exact: true })
  await expect(advancedDateInput).toHaveAttribute('placeholder', '')
  // Given 真实采购订单高级筛选中的日期字段，When 日期输入框获得焦点，Then 日历自动打开且不显示独立日历按钮。
  await advancedDateInput.focus()
  await expect(page.getByRole('button', { name: '打开筛选日期日历', exact: true })).toHaveCount(0)
  const advancedDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(advancedDateCalendar).toBeVisible()
  const advancedCalendarBounds = await advancedDateCalendar.boundingBox()
  expect(advancedCalendarBounds).not.toBeNull()
  expect(advancedCalendarBounds!.x).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.y).toBeGreaterThanOrEqual(0)
  expect(advancedCalendarBounds!.x + advancedCalendarBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(advancedCalendarBounds!.y + advancedCalendarBounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  const advancedCalendarZIndex = await advancedDateCalendar.evaluate(element => Number.parseInt(getComputedStyle(element).zIndex, 10))
  expect(advancedCalendarZIndex).toBeGreaterThan(10)
  await page.keyboard.press('Escape')
  await expect(advancedDateCalendar).toBeHidden()
  await advancedDateInput.fill('2026-12-02')
  // Given 高级筛选日期值已填写，Then 输入本身有足够文本空间，不被清除按钮挤压。
  const advancedDateInputBounds = await advancedDateInput.boundingBox()
  expect(advancedDateInputBounds).not.toBeNull()
  expect(advancedDateInputBounds!.width).toBeGreaterThanOrEqual(190)
  // Given 高级筛选的日期值由 ZDatePicker 渲染，When 聚焦，Then 焦点样式与快速搜索保持一致。
  await expectSoftDatePickerFocus(page, advancedDateInput)
  await advancedDateInput.screenshot({ path: 'artifacts/frontend-visual-captures/filter-date-focused.png' })
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 3, '状态')
  await chooseZSelect(page, '筛选操作符', 3, '等于')
  // 日期条件现在由独立的 ZDatePicker 提供名称“筛选日期”，因此这里只剩三个“筛选值”控件（含关联输入）。
  // Given 状态条件位于第二个嵌套条件组，When 选择未审核状态，Then 只操作该组内真实的 ZSelect，避免全页重复 aria-label 导致定位漂移。
  const nestedStatusValue = nestedGroups.nth(1).getByRole('combobox', { name: '筛选值', exact: true })
  await nestedStatusValue.click()
  const nestedStatusOptions = page.getByRole('listbox')
  await expect(nestedStatusOptions).toBeVisible()
  await nestedStatusOptions.getByRole('option', { name: '未审核', exact: true }).click()
  // Given 两个嵌套 AND 条件组已填写，When 保存视觉证据，Then 可检查完整高级筛选布局。
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/filter-panel-advanced.png', fullPage: true })
  // Then 用户看到“关闭 / 未审核”，但查询树中的状态仍使用稳定值 Closed / Draft。
  const localizedStatusFilterRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"value":"Closed"') && filters.includes('"value":"Draft"')
  })
  await page.getByRole('button', { name: '应用筛选' }).click()
  const localizedStatusRequest = await localizedStatusFilterRequest
  const localizedStatusFilters = new URL(localizedStatusRequest.url()).searchParams.get('filters') ?? ''
  expect(localizedStatusFilters).toContain('"value":"Closed"')
  expect(localizedStatusFilters).toContain('"value":"Draft"')
  await expect(page.getByTestId('list-pagination')).toContainText('1 条记录')
  await expect(page.getByText('状态：未审核')).toHaveCount(0)
  // Given 快速搜索和高级筛选共生效五条条件，When 查看筛选按钮，Then 显示统一条件数量并提供一键清除。
  const filterButton = page.getByRole('button', { name: '筛选', exact: true })
  await expect(filterButton).toContainText('5')
  const clearAllResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') && !url.searchParams.has('filters')
  })
  await page.getByRole('button', { name: '清除所有筛选条件' }).click()
  await clearAllResponse
  await expect(filterButton).not.toContainText('5')

  // Given 当前列表按默认最后更新时间排序，When 点击采购日期表头，Then 服务端收到升序排序请求。
  const sortedResponse = page.waitForResponse(response =>
    response.url().includes('sortField=order_date') && response.url().includes('sortDirection=asc'))
  await liveGridRegion.getByRole('button', { name: '采购日期', exact: true }).click()
  await sortedResponse
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list.png', fullPage: true })

  // Given 列表可能包含其他测试遗留的历史记录，When 重新按当前供应商快速搜索，Then 目标订单进入当前页。
  const supplierQuickSearch = page.getByRole('combobox', { name: '供应商' })
  // 清空后重新输入，确保即使输入框保留了旧显示文本，也会触发新的关联搜索。
  await supplierQuickSearch.fill('')
  const supplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === supplierName
  })
  await supplierQuickSearch.fill(supplierName)
  const supplierSearchResult = await supplierSearchResponse
  expect(supplierSearchResult.ok()).toBeTruthy()
  const supplierSearchData = await supplierSearchResult.json() as { items: Array<{ label: string }> }
  expect(supplierSearchData.items.some(option => option.label === supplierName)).toBeTruthy()
  await expect(page.getByRole('option', { name: supplierName })).toBeVisible()
  const targetSupplierResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id)
  })
  await page.getByRole('option', { name: supplierName }).click()
  await targetSupplierResponse
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)

  // Given 列表中的目标采购订单，When 打开并返回列表，Then 搜索与筛选状态由工作区恢复。
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toHaveCount(2)
  await page.getByRole('row').filter({ hasText: supplierName }).first().locator('button').first().click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-02')
  await page.getByTestId('document-edit').click()
  const saveButton = page.getByTestId('document-save')
  // 先编辑字段使表单进入 dirty 状态；干净表单禁用保存按钮是正常的防误操作行为。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-03')
  await expect(saveButton).toBeEnabled()

  // Given 已加载且有未保存修改的未审核单据，When 另一个请求先更新版本，Then 当前表单提交旧版本必须提示乐观锁冲突。
  const beforeConflict = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  const originalLine = (beforeConflict.items as Record<string, unknown>[])[0]!
  const originalVersion = Number(beforeConflict.version)
  expect(originalVersion).toBeGreaterThan(0)
  const concurrent = await request.put(api + '/api/v1/documents/purchase_order/' + orderId, {
    data: {
      version: originalVersion,
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-04',
      items: [{
        id: originalLine.id,
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(concurrent.ok()).toBeTruthy()
  expect(Number((await concurrent.json()).version)).toBe(originalVersion + 1)
  await saveButton.click()
  await expect(page.getByText('这张采购订单已被其他用户修改。请重新加载最新版本后再继续。')).toBeVisible()
  await page.getByRole('button', { name: '重新加载最新版本' }).click()
  await expect(page.getByLabel('采购日期', { exact: true })).toHaveValue('2026-12-04')
  await page.getByRole('button', { name: '编辑', exact: true }).click()

  // Given 已重新加载服务端最新版本，When 再次修改并保存，Then 新版本应成功持久化。
  await page.getByLabel('采购日期', { exact: true }).fill('2026-12-05')
  await page.getByTestId('document-save').click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  const updated = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(updated.version).toBe(originalVersion + 2)
  expect(updated.order_date).toBe('2026-12-05')

  // Given 列表仍保留快速搜索与已应用筛选，When 清除筛选，Then 只清空筛选条件而保留快速搜索。
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue(supplierName)
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')

  // Given 当前供应商快速搜索与表头排序已生效，When 再应用状态筛选，Then 刷新必须完整保留搜索、筛选、排序和页码。
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, '未审核')
  await page.getByRole('button', { name: '应用筛选' }).click()
  await expect(page.getByTestId('list-pagination')).toContainText('2 条记录')
  const refreshWithQuery = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('sortField') === 'order_date' &&
      url.searchParams.get('sortDirection') === 'asc' &&
      filters.includes('"field":"supplier"') && filters.includes(supplier.id) &&
      filters.includes('"field":"status"') && filters.includes('Draft')
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshWithQuery

  // Given 当前页有两条符合条件的采购订单，When 选中其中一条并导出已选记录，Then XLSX 工作簿只能包含表头和这一条记录。
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const selectedExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /导出已选记录（1）/ }).click()
  const selectedDownload = await selectedExport
  expect(selectedDownload.suggestedFilename()).toBe('purchase_order-selected.xlsx')
  const selectedXlsx = await readFile((await selectedDownload.path())!)
  const selectedWorkbook = selectedXlsx.toString('utf8')
  expect(selectedXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(selectedWorkbook).toContain('xl/worksheets/sheet1.xml')
  expect(selectedWorkbook.match(/<row r=/g)).toHaveLength(2)
  expect(selectedWorkbook).toContain(supplierName)

  // Given 已选记录导出完成，When 导出当前页，Then XLSX 工作簿应包含当前页两条记录而非仅选中行。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  const pageExport = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出当前页' }).click()
  const pageDownload = await pageExport
  expect(pageDownload.suggestedFilename()).toBe('purchase_order-page.xlsx')
  const pageXlsx = await readFile((await pageDownload.path())!)
  const pageWorkbook = pageXlsx.toString('utf8')
  expect(pageXlsx.toString('hex', 0, 4)).toBe('504b0304')
  expect(pageWorkbook.match(/<row r=/g)).toHaveLength(3)
  expect(pageWorkbook.match(new RegExp(supplierName, 'g'))).toHaveLength(2)

  // Given 快速搜索输入框位于更多菜单之外，When 点击更多菜单外的快速搜索输入框，Then 菜单应关闭且输入值保持不变。
  const outsideMenuTarget = await page.locator('input[aria-label="采购日期"]').boundingBox()
  expect(outsideMenuTarget).not.toBeNull()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await page.mouse.click(
    outsideMenuTarget!.x + outsideMenuTarget!.width / 2,
    outsideMenuTarget!.y + outsideMenuTarget!.height / 2,
  )
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toHaveCount(0)

  // Given 快速搜索、筛选和排序均已设置，When 选择更多菜单中的清除查询条件，Then 所有查询条件清空并回到第一页。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const clearQueryResponses: string[] = []
  const captureClearQueryResponse = (response: import('@playwright/test').Response) => {
    const url = new URL(response.url())
    if (url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null) {
      clearQueryResponses.push(response.url())
    }
  }
  page.on('response', captureClearQueryResponse)
  const clearQueryResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('filters') === null &&
      url.searchParams.get('sortField') === null
  })
  await page.getByRole('menuitem', { name: '清除查询条件' }).click()
  await clearQueryResponse
  await page.waitForLoadState('networkidle')
  page.off('response', captureClearQueryResponse)
  expect(clearQueryResponses).toHaveLength(1)
  await expect(page.getByRole('combobox', { name: '供应商' })).toHaveValue('')
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '更多' })).toBeVisible()
  await expect(page.getByTestId('list-toolbar-actions').getByRole('button', { name: '新建' })).toBeVisible()

  // Given 当前采购订单列表有数据，When 将日期筛选为不存在的日期，Then 显示区别于真正空列表的无搜索结果状态。
  const noSearchResults = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      (url.searchParams.get('filters') ?? '').includes('1900-01-01')
  })
  await page.locator('input[aria-label="采购日期"]').fill('1900-01-01')
  await noSearchResults
  await expect(page.getByRole('status').filter({ hasText: '未找到匹配记录' })).toBeVisible()
  await expect(page.getByRole('button', { name: '清除搜索条件' })).toBeVisible()
  // Given 日期输入框聚焦后打开日历浮层。
  // When 用户先按 Escape 关闭日历。
  // Then 点击清除搜索条件时不再被日期浮层拦截。
  const purchaseDateCalendar = page.locator('[data-ztx-date-calendar]')
  await expect(purchaseDateCalendar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(purchaseDateCalendar).toBeHidden()
  await page.getByRole('button', { name: '清除搜索条件' }).click()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()

  // Given Supplier Metadata 未声明 views.list.quickFilters，When 打开供应商列表，Then 不应出现快速搜索控件。
  const supplierMetadataResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/metadata/supplier'))
  const supplierListResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier'))
  await page.goto('/developer/lists/supplier')
  await Promise.all([supplierMetadataResponse, supplierListResponse])
  const supplierToolbar = page.getByRole('button', { name: '新建' }).locator('xpath=ancestor::header[1]')
  await expect(supplierToolbar.locator('input, [role="combobox"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '筛选', exact: true })).toBeVisible()

  // Given 列表切换到 Pad 竖屏，When 检查顶部和底部工具栏，Then 筛选、更多、新建仍在顶部，底栏只有导出、刷新并保持单行。
  await page.setViewportSize({ width: 768, height: 900 })
  const narrowQuickSearch = page.getByTestId('list-quick-search')
  const narrowToolbar = page.getByTestId('list-toolbar-actions')
  const narrowQuickBounds = await narrowQuickSearch.boundingBox()
  const narrowToolbarBounds = await narrowToolbar.boundingBox()
  const narrowWorkspaceBounds = await page.locator('.workspace-main').boundingBox()
  expect(narrowQuickBounds).not.toBeNull()
  expect(narrowToolbarBounds).not.toBeNull()
  expect(narrowWorkspaceBounds).not.toBeNull()
  expect(Math.abs(narrowQuickBounds!.y - narrowToolbarBounds!.y)).toBeLessThan(2)
  expect(narrowQuickBounds!.x + narrowQuickBounds!.width).toBeLessThanOrEqual(narrowToolbarBounds!.x + 1)
  expect(narrowToolbarBounds!.x + narrowToolbarBounds!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width)

  const narrowTopActions = page.getByTestId('list-toolbar-actions')
  await expect(narrowTopActions.getByRole('button', { name: '筛选' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '更多' })).toBeVisible()
  await expect(narrowTopActions.getByRole('button', { name: '新建' })).toBeVisible()
  const narrowFooterActions = page.getByTestId('list-footer-actions')
  const narrowButtonBounds = await Promise.all(['导出', '刷新'].map(async label =>
    narrowFooterActions.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(narrowButtonBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < narrowButtonBounds.length; index++) {
    const firstCenter = narrowButtonBounds[0]!.y + narrowButtonBounds[0]!.height / 2
    const currentCenter = narrowButtonBounds[index]!.y + narrowButtonBounds[index]!.height / 2
    expect(Math.abs(currentCenter - firstCenter)).toBeLessThan(3)
    expect(narrowButtonBounds[index]!.x).toBeGreaterThan(narrowButtonBounds[index - 1]!.x)
  }
  expect(narrowButtonBounds[1]!.x + narrowButtonBounds[1]!.width).toBeLessThanOrEqual(narrowWorkspaceBounds!.x + narrowWorkspaceBounds!.width + 1)


  // Given 供应商列表正常加载，When 服务端返回空集合，Then 显示真正的无数据状态而非无搜索结果。
  await page.setViewportSize({ width: 1280, height: 900 })
  const supplierListRoute = '**/api/v1/documents/supplier*'
  await page.route(supplierListRoute, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0 }),
  }))
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: '暂无数据' })).toBeVisible()
  await expect(page.getByText('未找到匹配记录')).toHaveCount(0)
  await page.unroute(supplierListRoute)

  // Given 列表服务暂时不可用，When 加载失败，Then 显示错误状态和可执行的重试操作。
  await page.route(supplierListRoute, route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: '测试用服务暂不可用' }),
  }))
  await page.reload()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
  await page.unroute(supplierListRoute)
  const retryResponse = page.waitForResponse(response =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname.endsWith('/api/v1/documents/supplier') &&
    response.ok(),
  )
  await page.getByRole('button', { name: '重试' }).click()
  await retryResponse
  // Then 重试恢复真实 API 后应重新显示服务端记录，并清除加载错误。
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: '加载失败' })).toHaveCount(0)

})

test('真实 PostgreSQL API：删除单据需版本匹配并级联删除明细', async ({ request }) => {
  // Given 独立的供应商、物料和含一条明细的采购订单，When 执行删除链路，Then 真实 PostgreSQL 数据必须遵守版本保护和明细级联规则。
  const suffix = randomUUID().replaceAll('-', '')
  const supplierResponse = await request.post(api + '/api/v1/documents/supplier', {
    data: {
      supplier_code: 'LUI-DELETE-' + suffix,
      supplier_name: 'Delete Test Supplier ' + suffix,
      status: 'Active',
    },
  })
  expect(supplierResponse.ok()).toBeTruthy()
  const supplier = await supplierResponse.json() as { id: string }

  const itemResponse = await request.post(api + '/api/v1/documents/item', {
    data: {
      item_code: 'LUI-DELETE-' + suffix,
      item_name: 'Delete Test Item ' + suffix,
      item_type: 'Raw Material',
      description: 'Document delete integration test',
    },
  })
  expect(itemResponse.ok()).toBeTruthy()
  const item = await itemResponse.json() as { id: string }

  const createResponse = await request.post(api + '/api/v1/documents/purchase_order', {
    data: {
      supplier: supplier.id,
      currency: '00000000-0000-0000-0000-000000000102',
      order_date: '2026-12-22',
      items: [{
        item: item.id,
        unit: '00000000-0000-0000-0000-000000000104',
        quantity: 1,
        unit_price: 10,
      }],
    },
  })
  expect(createResponse.ok()).toBeTruthy()
  const created = await createResponse.json() as { id: string; version: number }
  expect(created.id).toBeTruthy()

  // Then 真实数据库中确实存在一条子表明细，为后续验证数据库 ON DELETE CASCADE 提供前置条件。
  const getCreated = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(getCreated.ok()).toBeTruthy()
  const original = await getCreated.json() as {
    version: number
    supplier: string
    currency: string
    items: Array<{ id: string; item: string; unit: string; quantity: number; unit_price: number }>
  }
  expect(original.items).toHaveLength(1)
  expect(original.items[0]?.id).toBeTruthy()

  // Given 单据已更新到新版本，When 客户端仍使用旧版本删除，Then Runtime / PostgreSQL 必须拒绝并保留父单据及明细。
  const updateResponse = await request.put(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: {
      version: original.version,
      supplier: original.supplier,
      currency: original.currency,
      order_date: '2026-12-23',
      items: [{
        id: original.items[0]!.id,
        item: original.items[0]!.item,
        unit: original.items[0]!.unit,
        quantity: 2,
        unit_price: 12.5,
      }],
    },
  })
  expect(updateResponse.ok()).toBeTruthy()
  const updated = await updateResponse.json() as { version: number }
  expect(updated.version).toBe(original.version + 1)

  const staleDelete = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: original.version },
  })
  expect(staleDelete.status()).toBe(409)
  const conflict = await staleDelete.json() as { code: string }
  expect(conflict.code).toBe('VERSION_CONFLICT')
  const retainedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(retainedResponse.ok()).toBeTruthy()
  const retained = await retainedResponse.json() as { version: number; items: unknown[] }
  expect(retained.version).toBe(updated.version)
  expect(retained.items).toHaveLength(1)

  // When 使用最新版本删除，Then DocumentRoutes 返回 204，且父记录删除成功（数据库外键负责级联删除子表明细）。
  const deleteResponse = await request.delete(api + '/api/v1/documents/purchase_order/' + created.id, {
    data: { version: updated.version },
  })
  expect(deleteResponse.status()).toBe(204)
  const deletedResponse = await request.get(api + '/api/v1/documents/purchase_order/' + created.id)
  expect(deletedResponse.status()).toBe(404)
})


test('通用档案表单仅保留标题，不重复显示顶部编号和状态', async ({ page, request }) => {
  const suffix = randomUUID().replaceAll('-', '')
  const supplierCode = 'UI-HEADER-' + suffix
  const supplierName = 'Header Test Supplier ' + suffix

  // Given 创建一条包含编号和状态的供应商档案。
  const response = await request.post(api + '/api/v1/documents/supplier', {
    data: { supplier_code: supplierCode, supplier_name: supplierName, status: 'Active' },
  })
  expect(response.ok()).toBeTruthy()
  const supplier = await response.json() as { id: string }

  // When 打开不使用 columns 分组的供应商通用表单。
  await page.goto('/developer/documents/supplier/' + supplier.id)
  const form = page.getByTestId('document-form')
  // Then 表单不再额外重复显示 DocType 名称；统一使用基本信息分组标题和右侧编辑操作。
  await expect(form.getByRole('heading', { level: 1 })).toHaveCount(0)
  await expect(form.getByRole('heading', { level: 2, name: '基本信息' })).toBeVisible()
  await expect(form.getByTestId('document-edit')).toBeVisible()
  await expect(form.getByRole('combobox', { name: '状态' })).toBeVisible()
  await expect(form.getByLabel('供应商编码', { exact: true })).toHaveValue(supplierCode)
})
