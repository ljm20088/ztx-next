import { expect, test } from '@playwright/test'

test('平台管理员通过平台 Runtime 管理独立的控制面字典', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', '平台字典管理纵向验收仅在桌面 Chromium 执行')

  // Given 平台管理员已登录，平台字典元数据和控制面字典 API 可用。
  const admin = { id: 'platform-admin-1', username: 'platform.admin', mfaEnabled: false }
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(admin),
  }))
  const metadata = {
    doctype: 'Option Dictionary',
    scope: 'platform',
    table: 'platform.option_dictionary',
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
        sort: ['dictionary_code', 'dictionary_name', 'modified_at'],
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
  await page.route('**/api/v1/platform/metadata/Option%20Dictionary', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/platform/number-rules', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }),
  }))

  const dictionaryId = '30000000-0000-0000-0000-000000000001'
  let created: Record<string, unknown> | null = null
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Option Dictionary'), async route => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'GET' && created && url.pathname.endsWith('/' + String(created.id))) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(created) })
    }
    if (route.request().method() === 'GET' && url.pathname.endsWith('/' + dictionaryId)) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: dictionaryId,
          dictionary_code: 'platform_tenant_status',
          dictionary_name: '平台租户状态',
          description: '平台租户生命周期状态',
          items: [{ id: '40000000-0000-0000-0000-000000000003', line_no: 3, value: 'ACTIVE', label: '已启用', status: 'Active' }],
          version: 1,
        }),
      })
    }
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [{
            id: dictionaryId,
            dictionary_code: 'platform_tenant_status',
            dictionary_name: '平台租户状态',
            description: '平台租户生命周期状态',
          }],
          total: 1,
          page: 1,
          pageSize: 20,
        }),
      })
    }
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      created = {
        ...payload,
        id: '30000000-0000-0000-0000-000000000099',
        version: 1,
        items: (payload.items as Array<Record<string, unknown>>).map((row, index) => ({
          ...row,
          id: '40000000-0000-0000-0000-000000000099',
          line_no: index + 1,
        })),
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(created) })
    }
    if (route.request().method() === 'PATCH' && created && url.pathname.endsWith('/' + String(created.id))) {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      created = { ...created, ...payload, version: 2 }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(created) })
    }
    if (route.request().method() === 'DELETE' && created && url.pathname.endsWith('/' + String(created.id))) {
      created = null
      return route.fulfill({ status: 204 })
    }
    return route.fallback()
  })

  // When 平台管理员从平台导航进入字典管理并创建一条字典记录。
  await page.goto('/platform/admin')
  await page.getByRole('button', { name: '平台运营', exact: true }).click()
  await page.getByRole('menuitem', { name: '字典管理', exact: true }).click()
  await expect(page).toHaveURL(/\/platform\/dictionaries$/)
  await expect(page.getByText('平台租户状态', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await page.locator('#doc-dictionary_code').fill('platform_test_status')
  await page.locator('#doc-dictionary_name').fill('平台测试状态')
  await page.getByRole('button', { name: '添加明细', exact: true }).click()
  await page.locator('[data-grid-cell="items-0-0"]').fill('ON')
  await page.locator('[data-grid-cell="items-0-1"]').fill('开启')

  // Then 创建请求只能访问平台 Runtime，字典和字典项由通用表单提交。
  const createRequest = page.waitForRequest(request =>
    request.url().includes('/api/v1/platform/documents/Option%20Dictionary') &&
    request.method() === 'POST',
  )
  await page.getByTestId('document-save').click()
  const request = await createRequest
  const payload = request.postDataJSON() as { dictionary_code: string; items: Array<{ value: string; label: string }> }
  expect(payload.dictionary_code).toBe('platform_test_status')
  expect(payload.items).toEqual([expect.objectContaining({ value: 'ON', label: '开启' })])
  await expect(page.getByText('字典档案已保存')).toBeVisible()

  // When 管理员继续编辑字典项，然后删除这条未被 Metadata 引用的测试字典。
  await page.getByTestId('document-edit').click()
  await page.locator('[data-grid-cell="items-0-1"]').fill('已开启')
  const updateRequest = page.waitForRequest(request =>
    request.url().endsWith('/api/v1/platform/documents/Option%20Dictionary/30000000-0000-0000-0000-000000000099') &&
    request.method() === 'PATCH',
  )
  await page.getByTestId('document-save').click()
  const update = await updateRequest
  const updatePayload = update.postDataJSON() as { version: number; items: Array<{ label: string }> }
  expect(updatePayload.version).toBe(1)
  expect(updatePayload.items[0]?.label).toBe('已开启')
  await expect(page.getByText('字典档案已保存')).toBeVisible()

  const deleteRequest = page.waitForRequest(request =>
    request.url().endsWith('/api/v1/platform/documents/Option%20Dictionary/30000000-0000-0000-0000-000000000099') &&
    request.method() === 'DELETE',
  )
  await page.getByRole('button', { name: '删除', exact: true }).click()
  const confirmation = page.getByRole('dialog')
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: '删除', exact: true }).click()
  await deleteRequest
  await expect(page).toHaveURL(/\/platform\/dictionaries$/)
  await page.screenshot({ path: `artifacts/frontend-visual-captures/platform-dictionary-${testInfo.project.name}.png`, fullPage: true })
})
