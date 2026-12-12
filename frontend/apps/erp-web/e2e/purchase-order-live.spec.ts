import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const api = 'http://127.0.0.1:8080'

async function chooseZSelect(page: import('@playwright/test').Page, label: string, index: number, option: string) {
  await page.getByLabel(label).nth(index).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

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
  const itemCell = page.locator('[data-grid-cell="items-0-0"]')
  const unitCell = page.locator('[data-grid-cell="items-0-2"]')
  const quantityCell = page.locator('[data-grid-cell="items-0-3"]')
  const priceCell = page.locator('[data-grid-cell="items-0-4"]')
  await itemCell.fill(itemName)
  await page.getByRole('option', { name: itemName }).click()
  await unitCell.fill('EA')
  await page.getByRole('option', { name: 'EA' }).click()
  await quantityCell.fill('0')
  await priceCell.fill('12.5')
  await page.locator('footer.sticky').getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('采购数量必须大于零').first()).toBeVisible()
  await expect(quantityCell).toHaveAttribute('aria-invalid', 'true')

  // Given 服务端返回明细字段错误，When 用户修正数量，Then 错误定位应清除且可继续保存。
  await quantityCell.fill('2')
  await quantityCell.press('Enter')
  await expect(priceCell).toBeFocused()
  await expect(page.getByText('25.00').first()).toBeVisible()
  await expect(quantityCell).not.toHaveAttribute('aria-invalid', 'true')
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
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('search') === null
  })
  await page.goto('/developer/lists/purchase_order')
  await initialListResponse
  // Given 列表已完成 Metadata 和首屏数据加载，When 搜索字段选择器显示默认字段，Then 再开始搜索交互。
  await expect(page.getByLabel('搜索字段范围')).toContainText('单据编号')
  // 每次重试都用独立后缀筛选本轮 21 条数据，避免上次失败尝试留下的数据污染分页断言。
  const paginationSearch = 'List Page Supplier ' + suffix
  const scopeRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('search') === null &&
      url.searchParams.get('searchFields') === 'name,supplier,status'
  })
  await page.getByLabel('搜索字段范围').click()
  await page.getByRole('option', { name: '全部字段', exact: true }).click()
  await expect(page.getByLabel('搜索字段范围')).toContainText('全部字段')
  const scopeQuery = new URL((await scopeRequest).url()).searchParams
  expect(scopeQuery.get('searchFields')).toBe('name,supplier,status')
  const paginationSearchRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('search') === paginationSearch
  })
  await page.getByLabel('搜索关键词').fill(paginationSearch)
  await page.getByLabel('搜索关键词').press('Enter')
  const searchQuery = new URL((await paginationSearchRequest).url()).searchParams
  expect(searchQuery.get('searchFields')).toBe('name,supplier,status')
  await expect(page.getByText('共 21 条')).toBeVisible()
  console.log('Observed purchase-order list requests:', observedListRequests)
  await expect(page.getByRole('button', { name: '2', exact: true })).toBeVisible()
  const pageTwoResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/documents/purchase_order?') && response.url().includes('page=2'))
  await page.getByRole('button', { name: '2', exact: true }).click()
  await pageTwoResponse
  await expect(page.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('row')).toHaveCount(2)

  // Given 列表工具栏已呈现，When 查看右侧操作组，Then 顺序严格为筛选、刷新、导出、更多、新建。
  const searchBounds = await page.getByLabel('搜索关键词').boundingBox()
  const filterBounds = await page.getByRole('button', { name: '筛选' }).boundingBox()
  expect(searchBounds).not.toBeNull()
  expect(filterBounds).not.toBeNull()
  // 工具栏使用 items-center 对齐；按钮和输入框高度不同，比较垂直中心而不是顶部坐标。
  expect(Math.abs(
    (searchBounds!.y + searchBounds!.height / 2) - (filterBounds!.y + filterBounds!.height / 2),
  )).toBeLessThan(3)
  expect(filterBounds!.x).toBeGreaterThan(searchBounds!.x)
  const actionBounds = await Promise.all(['筛选', '刷新', '导出', '更多', '新建'].map(async label =>
    page.getByRole('button', { name: label, exact: true }).boundingBox(),
  ))
  expect(actionBounds.every(Boolean)).toBe(true)
  for (let index = 1; index < actionBounds.length; index++) {
    expect(actionBounds[index]!.x).toBeGreaterThan(actionBounds[index - 1]!.x)
  }
  // Given 导出入口可用，When 打开导出菜单，Then 只有统一入口并显示当前页导出动作。
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '导出当前页' })).toBeVisible()
  await page.keyboard.press('Escape')
  // Given 更多菜单打开，When 查看辅助动作，Then 刷新不在更多菜单中。
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '清除查询条件' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /刷新/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Given 当前位于第 2 页，When 点击独立刷新按钮，Then 保留页码并重新请求服务端。
  const refreshResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '2'
  })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await refreshResponse
  // Given 搜索框使用 ZTX 统一输入控件，When 聚焦，Then 不出现浏览器默认黑色轮廓。
  await page.getByLabel('搜索关键词').focus()
  await expect.poll(() => page.getByLabel('搜索关键词').evaluate(element => getComputedStyle(element).outlineStyle)).toBe('none')

  // Given 搜索目标供应商，When 提交快速搜索，Then 只返回该供应商的采购订单。
  const searchResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('page') === '1' &&
      url.searchParams.get('search') === supplierName &&
      url.searchParams.get('searchFields') === 'name,supplier,status'
  })
  await page.getByLabel('搜索关键词').fill(supplierName)
  await page.getByLabel('搜索关键词').press('Enter')
  await searchResponse
  await expect(page.getByRole('button', { name: '1', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('共 1 条')).toBeVisible()

  // Given 全字段搜索已找到目标供应商，When 将范围切换为供应商单字段，Then API 只收到 supplier 白名单字段。
  await page.getByLabel('搜索字段范围').click()
  await page.getByRole('option', { name: '供应商', exact: true }).click()
  const singleFieldResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/api/v1/documents/purchase_order') &&
      url.searchParams.get('search') === supplierName &&
      url.searchParams.get('searchFields') === 'supplier'
  })
  await page.getByLabel('搜索关键词').fill(supplierName)
  await page.getByLabel('搜索关键词').press('Enter')
  await singleFieldResponse
  await expect(page.getByText('共 1 条')).toBeVisible()

  // Given 全字段搜索与单字段搜索均已验证，When 切换回全部字段，Then 后续查询恢复联合搜索范围。
  await page.getByLabel('搜索字段范围').click()
  await page.getByRole('option', { name: '全部字段', exact: true }).click()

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
  await page.getByRole('button', { name: '筛选' }).click()
  const filterDialog = page.getByRole('dialog', { name: '筛选条件' })
  await expect(filterDialog).toBeVisible()
  const dialogBounds = await filterDialog.boundingBox()
  expect(dialogBounds).not.toBeNull()
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.keyboard.press('Escape')
  await expect(filterDialog).not.toBeVisible()
  await page.getByRole('button', { name: '筛选' }).click()
  await expect(filterDialog).toBeVisible()
  await expect(page.getByRole('button', { name: '+ 添加条件组' })).toHaveCount(0)
  await page.getByRole('button', { name: '高级条件' }).click()
  const rootFilterGroup = page.getByRole('group', { name: '筛选条件组' })
  await rootFilterGroup.getByRole('button', { name: '+ 添加条件组', exact: true }).last().click()
  const nestedGroups = page.getByRole('group', { name: '嵌套筛选条件组' })
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 0, '状态')
  await chooseZSelect(page, '筛选操作符', 0, '等于')
  await chooseZSelect(page, '筛选值', 0, 'Closed')
  await nestedGroups.nth(0).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 1, '供应商')
  await chooseZSelect(page, '筛选操作符', 1, '等于')
  await page.getByLabel('筛选值').nth(1).fill(supplierName)
  await page.getByRole('option', { name: supplierName }).click()

  // Given 第一组条件无法匹配当前草稿单据，When 增加第二个 AND 组，Then OR 组合仍能命中目标单据。
  await rootFilterGroup.getByRole('button', { name: '+ 添加条件组', exact: true }).last().click()
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 2, '采购日期')
  await chooseZSelect(page, '筛选操作符', 2, '等于')
  await page.getByLabel('筛选值').nth(2).fill('2026-12-02')
  await nestedGroups.nth(1).getByRole('button', { name: '+ 添加条件', exact: true }).click()
  await chooseZSelect(page, '筛选字段', 3, '状态')
  await chooseZSelect(page, '筛选操作符', 3, '等于')
  await chooseZSelect(page, '筛选值', 1, 'Draft')
  await page.getByRole('button', { name: '应用筛选' }).click()
  await expect(page.getByText('共 1 条')).toBeVisible()
  await expect(page.getByText('状态：Draft')).toHaveCount(0)

  // Given 当前列表按默认最后更新时间排序，When 点击采购日期表头，Then 服务端收到升序排序请求。
  const sortedResponse = page.waitForResponse(response =>
    response.url().includes('sortField=order_date') && response.url().includes('sortDirection=asc'))
  await page.getByRole('button', { name: /采购日期/ }).click()
  await sortedResponse
  await mkdir('artifacts/frontend-visual-captures', { recursive: true })
  await page.screenshot({ path: 'artifacts/frontend-visual-captures/purchase-order-list.png', fullPage: true })

  // Given 列表中的目标采购订单，When 打开并返回列表，Then 搜索与筛选状态由工作区恢复。
  await page.getByRole('row').filter({ hasText: supplierName }).locator('button').first().click()
  await expect(page.getByLabel('采购日期')).toHaveValue('2026-12-02')
  await page.goBack()
  await expect(page.getByLabel('搜索关键词')).toHaveValue(supplierName)
  await expect(page.getByRole('row').filter({ hasText: supplierName })).toBeVisible()
  await page.getByRole('row').filter({ hasText: supplierName }).locator('button').first().click()
  await expect(page.getByLabel('采购日期')).toHaveValue('2026-12-02')

  // Given 重新打开的草稿单据，When 另一个请求先更新版本，Then 当前表单保存必须提示乐观锁冲突。
  const beforeConflict = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  const originalLine = (beforeConflict.items as Record<string, unknown>[])[0]!
  const concurrent = await request.put(api + '/api/v1/documents/purchase_order/' + orderId, {
    data: {
      version: 1,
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
  await page.getByLabel('采购日期').fill('2026-12-03')
  await page.locator('footer.sticky').getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('这张采购订单已被其他用户修改。请重新加载最新版本后再继续。')).toBeVisible()
  await page.getByRole('button', { name: '重新加载最新版本' }).click()
  await expect(page.getByLabel('采购日期')).toHaveValue('2026-12-04')

  // Given 已重新加载服务端最新版本，When 再次修改并保存，Then 新版本应成功持久化。
  await page.getByLabel('采购日期').fill('2026-12-05')
  await page.locator('footer.sticky').getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('采购订单已保存')).toBeVisible()
  const updated = await (await request.get(api + '/api/v1/documents/purchase_order/' + orderId)).json() as Record<string, unknown>
  expect(updated.version).toBe(3)
  expect(updated.order_date).toBe('2026-12-05')

  // Given 列表仍保留快速搜索与已应用筛选，When 清除筛选，Then 只清空筛选条件而保留快速搜索。
  await page.goBack()
  await expect(page.getByLabel('搜索关键词')).toHaveValue(supplierName)
  await page.getByRole('button', { name: '筛选' }).click()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByLabel('搜索关键词')).toHaveValue(supplierName)
  await expect(page.getByText('共 2 条')).toBeVisible()
})
