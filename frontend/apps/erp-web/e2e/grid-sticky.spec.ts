import { expect, test } from '@playwright/test'

test('DataGrid 在桌面与 Pad 同时横纵滚动时保持表头、冻结列和选择热区对齐', async ({ page }, testInfo) => {
  // Given：模拟包含多列、多行的真实采购订单列表，强制同时出现横向和纵向溢出。
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'grid-user-1', username: 'grid.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
  const metadata = {
  "doctype": "Purchase Order",
  "label": "采购订单滚动验收",
  "version": 1,
  "fields": [
    {
      "name": "purchase_order_no",
      "label": "采购订单号",
      "type": "Text",
      "unique": true
    },
    {
      "name": "supplier",
      "label": "供应商",
      "type": "Link",
      "target": "Supplier"
    },
    {
      "name": "buyer",
      "label": "采购员",
      "type": "Text"
    },
    {
      "name": "status",
      "label": "状态",
      "type": "Select",
      "options": [
        "Draft",
        "Open"
      ]
    },
    {
      "name": "order_date",
      "label": "采购日期",
      "type": "Date"
    },
    {
      "name": "delivery_date",
      "label": "交货日期",
      "type": "Date"
    },
    {
      "name": "total_amount",
      "label": "订单金额",
      "type": "Money"
    },
    {
      "name": "quantity",
      "label": "采购数量",
      "type": "Quantity"
    },
    {
      "name": "warehouse",
      "label": "收货仓库",
      "type": "Text"
    }
  ],
  "views": {
    "list": {
      "fields": [
        "purchase_order_no",
        "supplier",
        "buyer",
        "status",
        "order_date",
        "delivery_date",
        "total_amount",
        "quantity",
        "warehouse"
      ],
      "filters": [
        "status"
      ],
      "sort": [
        "purchase_order_no"
      ],
      "pinnedColumns": [
        "purchase_order_no",
        "supplier"
      ]
    }
  }
}
  const rows = Array.from({ length: 60 }, (_, index) => ({
    id: `po-${index + 1}`,
    purchase_order_no: `PO-2026-${String(index + 1).padStart(4, '0')}`,
    supplier: 'supplier-1',
    supplier_display: '华东工业供应商有限公司',
    buyer: '采购员甲',
    status: index % 2 ? 'Draft' : 'Open',
    order_date: '2026-12-01',
    delivery_date: '2026-12-10',
    total_amount: 12500 + index * 100,
    quantity: 20 + index,
    warehouse: '华东一号仓库',
  }))

  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/documents/purchase_order*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: rows, total: rows.length, page: 1, pageSize: 100 }),
  }))

  await page.goto('/developer/lists/purchase_order')
  const region = page.getByTestId('data-grid-scroll-region')
  await expect(region).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(60)

  // When：将真实列表滚动区约束到窄视口，制造水平与垂直滚动条同时存在的情况。
  await region.evaluate(element => {
    Object.assign(element.style, {
      width: '640px',
      maxWidth: '100%',
      height: '260px',
      minHeight: '260px',
      flex: 'none',
    })
  })
  await expect.poll(() => region.evaluate(element =>
    element.scrollWidth > element.clientWidth + 1 && element.scrollHeight > element.clientHeight + 1,
  )).toBe(true)

  // Given：纵向滚动条已经出现时，记录可用宽度；暂时移除多余行模拟滚动条消失，再恢复。
  const clientWidthWithVerticalOverflow = await region.evaluate(element => {
    const body = element.querySelector('tbody')!
    const existingRows = [...body.querySelectorAll('tr')]
    const removedRows = existingRows.slice(5)
    removedRows.forEach(row => row.remove())
    const withoutOverflow = element.clientWidth
    removedRows.forEach(row => body.append(row))
    return { withoutOverflow, withOverflow: element.clientWidth }
  })
  // Then：滚动条槽位稳定，纵向溢出出现 / 消失不会改变可用宽度。
  expect(clientWidthWithVerticalOverflow.withOverflow).toBe(clientWidthWithVerticalOverflow.withoutOverflow)

  // When：同时滚动到右侧和底部，检查冻结标题与行号 / 选择列及业务冻结列仍然对齐。
  await region.evaluate(element => {
    element.scrollLeft = element.scrollWidth
    element.scrollTop = element.scrollHeight
  })
  await expect.poll(() => region.evaluate(element => element.scrollLeft > 0 && element.scrollTop > 0)).toBe(true)

  const geometry = await region.evaluate(element => {
    const numberHeader = element.querySelector('thead th[aria-label="行号"]')!
    const selectionHeader = element.querySelector('thead th:nth-child(2)')!
    const lastRow = element.querySelector('tbody tr:last-child')!
    const numberCell = lastRow.querySelector('td:nth-child(1)')!
    const selectionCell = lastRow.querySelector('td:nth-child(2)')!
    const orderHeader = element.querySelector('th[data-column-id="purchase_order_no"]')!
    const orderCell = lastRow.querySelector('td[data-column-id="purchase_order_no"]')!
    const supplierHeader = element.querySelector('th[data-column-id="supplier"]')!
    const supplierCell = lastRow.querySelector('td[data-column-id="supplier"]')!
    const checkboxLabel = selectionCell.querySelector('label.ztx-checkbox')!
    const checkboxHeaderLabel = selectionHeader.querySelector('label.ztx-checkbox')!
    const rect = (node: Element) => {
      const bounds = node.getBoundingClientRect()
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    }
    return {
      viewport: rect(element),
      clientLeft: element.clientLeft,
      clientTop: element.clientTop,
      scrollTop: element.scrollTop,
      scrollLeft: element.scrollLeft,
      scrollHeight: element.scrollHeight,
      scrollWidth: element.scrollWidth,
      scrollbarGutter: getComputedStyle(element).scrollbarGutter,
      numberHeader: rect(numberHeader),
      selectionHeader: rect(selectionHeader),
      numberCell: rect(numberCell),
      selectionCell: rect(selectionCell),
      orderHeader: rect(orderHeader),
      orderCell: rect(orderCell),
      supplierHeader: rect(supplierHeader),
      supplierCell: rect(supplierCell),
      headerZIndices: [numberHeader, selectionHeader, orderHeader, supplierHeader].map(header => getComputedStyle(header).zIndex),
      checkboxLabel: rect(checkboxLabel),
      checkboxHeaderLabel: rect(checkboxHeaderLabel),
      coarse: matchMedia('(pointer: coarse)').matches,
    }
  })

  // Then：固定表头仍贴合滚动视口顶部，两个结构列在表头和数据区位置、宽度完全一致。
  const expectedSelectionWidth = geometry.coarse ? 40 : 32
  const expectedRowNumberWidth = geometry.numberHeader.width
  const scrollportLeft = geometry.viewport.x + geometry.clientLeft
  expect(geometry.numberHeader.x).toBeCloseTo(scrollportLeft, 0)
  expect(geometry.numberCell.x).toBeCloseTo(geometry.numberHeader.x, 0)
  expect(geometry.selectionHeader.x).toBeCloseTo(geometry.numberHeader.x + expectedRowNumberWidth, 0)
  expect(geometry.selectionCell.x).toBeCloseTo(geometry.selectionHeader.x, 0)
  expect(geometry.orderHeader.x).toBeCloseTo(geometry.selectionHeader.x + expectedSelectionWidth, 0)
  expect(geometry.orderCell.x).toBeCloseTo(geometry.orderHeader.x, 0)
  expect(geometry.supplierCell.x).toBeCloseTo(geometry.supplierHeader.x, 0)
  expect(geometry.supplierHeader.x).toBeCloseTo(geometry.orderHeader.x + geometry.orderHeader.width, 0)
  expect(geometry.numberHeader.width).toBeGreaterThanOrEqual(32)
  expect(geometry.numberCell.width).toBeCloseTo(geometry.numberHeader.width, 0)
  // 行号 / 选择表头与普通业务表头处于同一层，避免冻结结构列压住导航浮层。
  expect(new Set(geometry.headerZIndices)).toEqual(new Set(['30']))
  expect(geometry.selectionHeader.width).toBeCloseTo(expectedSelectionWidth, 0)
  expect(geometry.selectionCell.width).toBeCloseTo(expectedSelectionWidth, 0)
  expect(geometry.orderHeader.y).toBeCloseTo(geometry.numberHeader.y, 0)
  expect(geometry.supplierHeader.y).toBeCloseTo(geometry.numberHeader.y, 0)
  expect(Math.abs(geometry.numberHeader.y - (geometry.viewport.y + geometry.clientTop))).toBeLessThan(3)
  expect(geometry.scrollbarGutter).toContain('stable')

  // Then：Pad 模式下整个复选框单元格可点击，而不是只有中间 16px 的小方框。
  const expectedTouchTarget = geometry.coarse ? 40 : 32
  expect(geometry.checkboxLabel.width).toBeGreaterThanOrEqual(expectedTouchTarget - 1)
  expect(geometry.checkboxLabel.height).toBeGreaterThanOrEqual(expectedTouchTarget - 1)
  expect(geometry.checkboxHeaderLabel.width).toBeGreaterThanOrEqual(expectedTouchTarget - 1)
  expect(geometry.checkboxHeaderLabel.height).toBeGreaterThanOrEqual(expectedTouchTarget - 1)

  // And：保存横纵滚动后的真实浏览器证据，供检查表头和冻结列视觉表现。
  await page.screenshot({
    path: `artifacts/frontend-visual-captures/grid-sticky-${testInfo.project.name}.png`,
    fullPage: false,
  })
})


test('采购订单列表与供应商档案列表的行号列弹性计算且复选框列固定宽度', async ({ page }, testInfo) => {
  // Given：同一租户内加载真实的两个 DocType Metadata，业务列数量分别不同。
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'grid-compare-user', username: 'grid.compare', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))

  const purchaseMetadata = {"doctype":"Purchase Order","table":"pur.purchase_order","label":"采购订单","fields":[{"name":"purchase_order_no","label":"采购订单编号","type":"Text","required":true,"unique":true},{"name":"supplier","label":"供应商","type":"Link","target":"Supplier"},{"name":"order_date","label":"采购日期","type":"Date"},{"name":"delivery_date","label":"要求交货日期","type":"Date"},{"name":"status","label":"状态","type":"Select","options":["Draft","Open","Closed","Cancelled"]},{"name":"total_amount","label":"订单总金额","type":"Money"}],"views":{"list":{"pinnedColumns":["purchase_order_no","supplier"],"fields":["purchase_order_no","supplier","order_date","delivery_date","status","total_amount"]}}}

  const supplierMetadata = {"doctype":"Supplier","table":"md.supplier","label":"供应商","displayField":"supplier_name","fields":[{"name":"supplier_code","label":"供应商编码","type":"Text","required":true,"unique":true},{"name":"supplier_name","label":"供应商名称","type":"Text","required":true},{"name":"status","label":"状态","type":"Select","options":["Active","Disabled"]}],"views":{"list":{}}}

  const purchaseRows = Array.from({ length: 8 }, (_, index) => ({
    id: `po-${index + 1}`,
    purchase_order_no: `PO-2026-${String(index + 1).padStart(4, '0')}`,
    supplier: 'supplier-1',
    supplier_display: '示例供应商有限公司',
    order_date: '2026-12-01',
    delivery_date: '2026-12-10',
    status: 'Draft',
    total_amount: 1000 + index,
  }))
  const supplierRows = Array.from({ length: 8 }, (_, index) => ({
    id: `supplier-${index + 1}`,
    supplier_code: `SUP-${String(index + 1).padStart(4, '0')}`,
    supplier_name: `供应商档案${index + 1}`,
    status: 'Active',
  }))

  await page.route('**/api/v1/metadata/*', route => {
    const doctype = new URL(route.request().url()).pathname.split('/').at(-1)
    const metadata = doctype === 'supplier' ? supplierMetadata : purchaseMetadata
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ valid: true, metadata, version: 1 }),
    })
  })
  await page.route('**/api/v1/documents/*', route => {
    const doctype = new URL(route.request().url()).pathname.split('/').at(-1)
    const items = doctype === 'supplier' ? supplierRows : purchaseRows
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items, total: items.length, page: 1, pageSize: 100 }),
    })
  })

  async function readUtilityWidths(path: string, listName: string) {
    await page.goto(path)
    const region = page.getByTestId('data-grid-scroll-region')
    await expect(region).toBeVisible()
    await expect(region.locator('tbody tr')).toHaveCount(8)
    await page.screenshot({
      path: `artifacts/frontend-visual-captures/grid-utility-columns-${listName}-${testInfo.project.name}.png`,
      fullPage: false,
    })
    return region.evaluate(element => {
      const rect = (node: Element) => node.getBoundingClientRect().width
      const numberHeader = element.querySelector('thead th[aria-label="行号"]')!
      const selectionHeader = element.querySelector('thead th:nth-child(2)')!
      const numberCell = element.querySelector('tbody tr:first-child td:nth-child(1)')!
      const selectionCell = element.querySelector('tbody tr:first-child td:nth-child(2)')!
      const utilityCols = [...element.querySelectorAll('colgroup col.ztx-grid-utility-column')]
      const widths = utilityCols.map(rect)
      const fillerColumn = element.querySelector('colgroup col.ztx-grid-fill-column')!
      const coarse = matchMedia('(pointer: coarse)').matches
      return {
        expectedSelection: coarse ? 40 : 32,
        numberHeader: rect(numberHeader),
        selectionHeader: rect(selectionHeader),
        numberCell: rect(numberCell),
        selectionCell: rect(selectionCell),
        utilityCols: widths,
        fillerCount: element.querySelectorAll('colgroup col.ztx-grid-fill-column').length,
        fillerWidth: rect(fillerColumn),
        tableWidth: rect(element.querySelector('table')!),
        scrollportWidth: element.clientWidth,
      }
    })
  }

  // When：相同浏览器视口依次打开采购订单和供应商档案列表，读取布局完成后的真实像素宽度。
  const purchase = await readUtilityWidths('/developer/lists/purchase_order', 'purchase-order')
  const supplier = await readUtilityWidths('/developer/lists/supplier', 'supplier')

  // Then：两页中表头、数据单元格和 colgroup 的行号 / 复选框列都严格为同一固定宽度。
  for (const layout of [purchase, supplier]) {
    expect(layout.numberHeader).toBeGreaterThanOrEqual(32)
    expect(layout.numberCell).toBeCloseTo(layout.numberHeader, 0)
    expect(layout.selectionHeader).toBeCloseTo(layout.expectedSelection, 0)
    expect(layout.selectionCell).toBeCloseTo(layout.expectedSelection, 0)
    expect(layout.utilityCols).toHaveLength(2)
    expect(layout.utilityCols[0]).toBeCloseTo(layout.numberHeader, 0)
    expect(layout.utilityCols[1]).toBeCloseTo(layout.expectedSelection, 0)
    expect(layout.fillerCount).toBe(1)
    expect(layout.fillerWidth).toBeGreaterThanOrEqual(0)
  }
  // 供应商列表业务列更少，剩余空间应由最后的填充列吸收，而不是分配给两列结构列。
  expect(supplier.fillerWidth).toBeGreaterThan(0)
  expect(purchase.numberHeader).toBeCloseTo(supplier.numberHeader, 0)
  expect(purchase.selectionHeader).toBeCloseTo(supplier.selectionHeader, 0)
  expect(purchase.numberCell).toBeCloseTo(supplier.numberCell, 0)
  expect(purchase.selectionCell).toBeCloseTo(supplier.selectionCell, 0)
})
