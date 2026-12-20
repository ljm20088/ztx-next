import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const longSupplierName = '嘉禾工业（长名称演示供应商）'

test('演示数据集：采购订单列表、供应商筛选与 Pad 布局', async ({ page }) => {
  // Given CI 已通过 demoDataSeed 准备固定数据集，When 打开采购订单列表，Then 列表应包含 24 张演示订单及 1 张先前创建的 CI 基础验收订单。
  const initialResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('filters') === null
  })
  await page.goto('/developer/lists/purchase_order')
  const initialResponse = await initialResponsePromise
  expect(initialResponse.ok()).toBeTruthy()
  const initialResult = await initialResponse.json() as { total: number }
  expect(initialResult.total).toBe(25)

  const footerSummary = page.getByTestId('list-footer-summary')
  await expect(footerSummary).toContainText('共 25 条')
  const grid = page.getByTestId('data-grid-scroll-region')
  await expect(grid).toBeVisible()
  await expect(grid.locator('tbody tr')).toHaveCount(20)
  await expect(page.locator('td[data-column-id="supplier"] button').first()).toBeVisible()
  await expect(page.locator('td[data-column-id="order_date"]').first()).not.toBeEmpty()
  await expect(page.locator('td[data-column-id="status"] .ztx-badge').first()).toBeVisible()
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toHaveClass(/text-right/)

  // Given 列表包含长名称供应商，When 通过 Link 快速搜索定位该供应商，Then 服务端筛选只返回其三张采购订单。
  const supplierSearchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/references/Supplier') &&
      url.searchParams.get('q') === '长名称演示供应商'
  })
  const supplierInput = page.getByRole('combobox', { name: '供应商' })
  await supplierInput.fill('长名称演示供应商')
  const searchResponse = await supplierSearchResponse
  expect(searchResponse.ok()).toBeTruthy()
  const searchResult = await searchResponse.json() as { items: Array<{ label: string }> }
  expect(searchResult.items.some(option => option.label === longSupplierName)).toBeTruthy()
  const options = page.getByRole('listbox', { name: '关联选项' })
  await expect(options).toBeVisible()
  // LinkSelect 的 option 同时显示 label 和 description，辅助技术名称包含两者；按可见主标签定位，避免把描述文本写死在测试中。
  const supplierOption = options.getByRole('option').filter({ hasText: longSupplierName })
  await expect(supplierOption).toHaveCount(1)
  await supplierOption.click()

  const supplierFilterResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    const filters = url.searchParams.get('filters') ?? ''
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      filters.includes('"field":"supplier"')
  })
  await supplierInput.press('Enter')
  const filteredResponse = await supplierFilterResponse
  expect(filteredResponse.ok()).toBeTruthy()
  const filteredResult = await filteredResponse.json() as { total: number }
  expect(filteredResult.total).toBe(3)
  await expect(footerSummary).toContainText('共 3 条')
  await expect(grid.locator('tbody tr')).toHaveCount(3)
  await expect(page.locator('td[data-column-id="supplier"] button')).toHaveText([
    longSupplierName,
    longSupplierName,
    longSupplierName,
  ])
  await expect(page.locator('td[data-column-id="total_amount"]').first()).toHaveText(/\d/)
  await expect(page.locator('td[data-column-id="order_date"]').first()).not.toBeEmpty()

  // Given 目标数据已在列表中呈现，When 在当前桌面或 Pad 视口采集，Then 保存真实数据集的浏览器证据，不更新像素基准图。
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  const viewport = page.viewportSize()
  if (!viewport) throw new Error('浏览器视口尺寸不可用')
  const captureName = 'purchase-order-demo-' + viewport.width + 'x' + viewport.height + '.png'
  await page.screenshot({
    path: 'artifacts/frontend-visual-captures/' + captureName,
    fullPage: true,
  })

  // Given Pad 视口下采购订单表格可能需要横向滚动，When 检查滚动区域，Then 表格保留完整业务列且页面本身不产生横向溢出。
  if (viewport.width <= 1180) {
    const dimensions = await grid.evaluate(element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }))
    expect(dimensions.scrollWidth).toBeGreaterThanOrEqual(dimensions.clientWidth)
    const pageOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(pageOverflow).toBe(false)
  }

  // Given 演示数据列表已完成检查，When 清除快速搜索条件，Then 列表恢复完整的 24 张演示订单及 1 张 CI 基础验收订单。
  const clearedResponsePromise = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().method() === 'GET' &&
      url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('filters') === null
  })
  await supplierInput.fill('')
  const clearedResponse = await clearedResponsePromise
  expect(clearedResponse.ok()).toBeTruthy()
  const clearedResult = await clearedResponse.json() as { total: number }
  expect(clearedResult.total).toBe(25)
  await expect(footerSummary).toContainText('共 25 条')
})
