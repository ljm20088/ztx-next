import { expect, test } from '@playwright/test'

test('字典档案通过通用列表和通用表单新建、维护字典项与删除', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', '字典管理纵向 CRUD 仅在桌面 Chromium 做首轮端到端验收')

  // Given 字典档案和字典项均注册为标准 DocType，表单明细由 Table 元数据驱动。
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      id: 'dictionary-user-1',
      username: 'dictionary.admin',
      tenantId: 'tenant-1',
      tenantCode: 'demo',
      role: 'TENANT_ADMIN',
    }),
  }))

  const metadata = {
    doctype: 'Option Dictionary',
    label: '字典档案',
    version: 1,
    displayField: 'dictionary_name',
    fields: [
      { name: 'dictionary_code', label: '字典编码', type: 'Text', required: true, unique: true },
      { name: 'dictionary_name', label: '字典名称', type: 'Text', required: true },
      { name: 'description', label: '说明', type: 'Text' },
      { name: 'items', label: '字典项', type: 'Table', target: 'option_dictionary_item' },
    ],
    children: [{
      doctype: 'Option Dictionary Item',
      parentField: 'items',
      fields: [
        { name: 'value', label: '选项编码', type: 'Text', required: true },
        { name: 'label', label: '显示名称', type: 'Text', required: true },
        { name: 'status', label: '使用状态', type: 'Select', required: true, defaultValue: 'Active', options: ['Active', 'Disabled'] },
      ],
    }],
    views: {
      list: {
        fields: ['dictionary_code', 'dictionary_name', 'description'],
        filters: ['dictionary_code', 'dictionary_name'],
        search: { defaultField: 'dictionary_name', fields: ['dictionary_code', 'dictionary_name'] },
      },
      form: {
        sections: [
          { label: '基本信息', fields: ['dictionary_code', 'dictionary_name', 'description'] },
          { label: '字典项', fields: ['items'] },
        ],
      },
    },
  }

  let saved: Record<string, unknown> | null = null
  let deleteVersion: number | null = null
  const dictionaryId = '00000000-0000-0000-0000-000000000071'

  await page.route('**/api/v1/metadata/option_dictionary', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/number-rules', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: [] }),
  }))
  await page.route(url => url.pathname === '/api/v1/documents/option_dictionary', async route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: saved ? [{
            id: dictionaryId,
            dictionary_code: saved.dictionary_code,
            dictionary_name: saved.dictionary_name,
            description: saved.description,
          }] : [],
          total: saved ? 1 : 0,
          page: 1,
          pageSize: 20,
        }),
      })
    }
    const payload = route.request().postDataJSON() as Record<string, unknown>
    const rows = Array.isArray(payload.items) ? payload.items as Record<string, unknown>[] : []
    saved = {
      ...payload,
      id: dictionaryId,
      version: 1,
      items: rows.map((row, index) => ({
        ...row,
        id: row.id ?? `00000000-0000-0000-0000-00000000008${index}`,
        line_no: index + 1,
      })),
    }
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(saved) })
  })
  await page.route(url => url.pathname === '/api/v1/documents/option_dictionary/' + dictionaryId, async route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: saved ? 200 : 404,
        contentType: 'application/json',
        body: JSON.stringify(saved ?? {}),
      })
    }
    if (route.request().method() === 'DELETE') {
      const payload = route.request().postDataJSON() as { version: number }
      deleteVersion = payload.version
      saved = null
      return route.fulfill({ status: 204 })
    }
    const payload = route.request().postDataJSON() as Record<string, unknown>
    saved = { ...saved, ...payload, version: 2 }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) })
  })

  // When 管理员从通用列表打开字典新建表单。
  await page.goto('/developer/lists/option_dictionary')
  await expect(page.getByTestId('list-pagination')).toContainText('0 条记录')
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await expect(page.getByRole('heading', { name: '基本信息' })).toBeVisible()
  await page.locator('#doc-dictionary_code').fill('purchase_order_status')
  await page.locator('#doc-dictionary_name').fill('采购订单状态')
  await page.locator('#doc-description').fill('采购订单业务状态')

  // When 用户在通用 Table 明细中新增两个字典项，不进入任何字典专用编辑页面。
  await page.getByRole('button', { name: '添加明细', exact: true }).click()
  await page.locator('[data-grid-cell="items-0-0"]').fill('Draft')
  await page.locator('[data-grid-cell="items-0-1"]').fill('未审核')
  await expect(page.getByRole('combobox', { name: '使用状态', exact: true })).toContainText('Active')

  await page.getByRole('button', { name: '添加明细', exact: true }).click()
  await page.locator('[data-grid-cell="items-1-0"]').fill('Open')
  await page.locator('[data-grid-cell="items-1-1"]').fill('打开')
  await expect(page.locator('[data-grid-cell="items-1-2"]')).toBeVisible()

  await page.getByRole('button', { name: '添加明细', exact: true }).click()
  await page.locator('[data-grid-cell="items-2-0"]').fill('Closed')
  await page.locator('[data-grid-cell="items-2-1"]').fill('关闭')

  await page.getByRole('button', { name: '添加明细', exact: true }).click()
  await page.locator('[data-grid-cell="items-3-0"]').fill('Cancelled')
  await page.locator('[data-grid-cell="items-3-1"]').fill('取消')

  // Then 保存请求携带稳定选项编码、中文标签和默认启用状态。
  const createRequest = page.waitForRequest(request =>
    request.url().includes('/api/v1/documents/option_dictionary') &&
    request.method() === 'POST',
  )
  await expect(page.getByTestId('document-save')).toBeVisible()
  await expect(page.locator('footer.sticky').getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await page.getByTestId('document-save').click()
  const request = await createRequest
  const payload = request.postDataJSON() as { dictionary_code: string; items: Array<{ value: string; label: string; status: string }> }
  expect(payload.dictionary_code).toBe('purchase_order_status')
  expect(payload.items).toEqual([
    expect.objectContaining({ value: 'Draft', label: '未审核', status: 'Active' }),
    expect.objectContaining({ value: 'Open', label: '打开', status: 'Active' }),
    expect.objectContaining({ value: 'Closed', label: '关闭', status: 'Active' }),
    expect.objectContaining({ value: 'Cancelled', label: '取消', status: 'Active' }),
  ])
  await expect(page.getByText('字典档案已保存')).toBeVisible()

  // When 用户继续在同一通用 FormView 修改字典项名称并停用一个选项。
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await page.getByTestId('document-edit').click()
  await page.locator('[data-grid-cell="items-0-1"]').fill('未审核（已调整）')
  await page.getByRole('combobox', { name: '使用状态', exact: true }).first().click()
  await page.getByRole('option', { name: 'Disabled', exact: true }).click()
  const updateRequest = page.waitForRequest(request =>
    request.url().endsWith('/api/v1/documents/option_dictionary/' + dictionaryId) &&
    request.method() === 'PATCH',
  )
  await page.getByTestId('document-save').click()
  const update = await updateRequest
  const updatePayload = update.postDataJSON() as { version: number; items: Array<{ id: string; label: string; status: string }> }
  expect(updatePayload.version).toBe(1)
  expect(updatePayload.items[0]).toEqual(expect.objectContaining({
    id: '00000000-0000-0000-0000-000000000080',
    label: '未审核（已调整）',
    status: 'Disabled',
  }))
  await expect(page.getByText('字典档案已保存')).toBeVisible()

  // When 用户使用通用 FormView 删除不再使用的字典。
  await page.getByRole('button', { name: '删除', exact: true }).click()
  const confirmation = page.getByRole('dialog')
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: '删除', exact: true }).click()
  await expect.poll(() => deleteVersion).toBe(2)

  // Then 通用表单回到通用字典列表，列表刷新后记录消失。
  await expect(page).toHaveURL(/\/developer\/lists\/option_dictionary$/)
  await expect(page.getByTestId('list-pagination')).toContainText('0 条记录')
  await page.screenshot({ path: `artifacts/frontend-visual-captures/dictionary-generic-${testInfo.project.name}.png`, fullPage: true })
})
