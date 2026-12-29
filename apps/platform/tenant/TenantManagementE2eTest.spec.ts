import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  // 平台租户状态字典来自控制面数据库，与当前企业会话及企业字典无关。
  const dictionaryId = '30000000-0000-0000-0000-000000000001'
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Option Dictionary'), route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/' + dictionaryId)) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: dictionaryId,
          dictionary_code: 'platform_tenant_status',
          dictionary_name: '平台租户状态',
          items: [
            { id: '40000000-0000-0000-0000-000000000001', value: 'PENDING', label: '待开通', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000002', value: 'PROVISIONING', label: '开通中', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000003', value: 'ACTIVE', label: '已启用', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000004', value: 'INACTIVE', label: '已停用', status: 'Active' },
            { id: '40000000-0000-0000-0000-000000000005', value: 'FAILED', label: '开通失败', status: 'Active' },
          ],
        }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{ id: dictionaryId, dictionary_code: 'platform_tenant_status' }],
        total: 1,
        page: 1,
        pageSize: 100,
      }),
    })
  })
})

const platformAdmin = {
  id: '00000000-0000-0000-0000-000000000001',
  username: 'platform.admin',
  mfaEnabled: false,
}

// 场景：平台租户入口直接使用通用列表和表单 Runtime。
test('平台管理员通过通用列表与表单创建并管理租户', async ({ page }, testInfo) => {
  // Given 平台管理员已登录，租户注册表为空。
  let tenants: Array<Record<string, unknown>> = []
  let tenantAuthCalls = 0
  await page.route('**/api/v1/tenant/auth/me', route => {
    tenantAuthCalls++
    return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'TENANT_AUTH_REQUIRED', message: '未登录' } }) })
  })
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(platformAdmin),
  }))
  const documentPath = '/api/v1/platform/documents/Platform%20Tenant'
  const tenantDocument = (tenant: Record<string, unknown>) => ({
    id: tenant.id,
    tenant_code: tenant.code,
    tenant_name: tenant.name,
    status: tenant.status,
    database_name: tenant.databaseName,
    last_error: tenant.lastError,
  })
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Platform Tenant'), async route => {
    const method = route.request().method()
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname)
    if (method === 'GET' && pathname === decodeURIComponent(documentPath)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: tenants.map(tenantDocument), total: tenants.length, page: 1, pageSize: 0 }),
      })
      return
    }
    if (method === 'GET' && pathname.startsWith(decodeURIComponent(documentPath) + '/')) {
      const tenant = tenants.find(item => item.id === pathname.split('/').at(-1))
      await route.fulfill({
        status: tenant ? 200 : 404,
        contentType: 'application/json',
        body: JSON.stringify(tenant ? tenantDocument(tenant) : {}),
      })
      return
    }
    if (method !== 'POST') return route.fallback()
    const action = pathname.split('/').at(-1)
    const payload = route.request().postDataJSON() as { id?: string; code?: string; name?: string }
    if (action === 'create') {
      tenants = [{
        id: '3408516e-0b8a-4d46-a4c2-7435c4c90f31',
        code: payload.code ?? '',
        name: payload.name ?? '',
        status: 'ACTIVE',
        databaseName: 'ztx_t_3408516e',
        lastError: null,
      }]
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ tenant: tenants[0], setupToken: 'tenant-one-time-token' }),
      })
      return
    }
    tenants = tenants.map(tenant => {
      if (tenant.id !== payload.id) return tenant
      if (action === 'update') return { ...tenant, code: payload.code, name: payload.name }
      if (action === 'disable') return { ...tenant, status: 'INACTIVE' }
      if (action === 'enable') return { ...tenant, status: 'ACTIVE' }
      return tenant
    })
    const tenant = tenants.find(item => item.id === payload.id)
    await route.fulfill({
      status: tenant ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(tenant ?? {}),
    })
  })

  // When 平台管理员打开租户列表。
  await page.goto('/platform/tenants')
  await expect(page.getByRole('button', { name: '新建' })).toBeVisible()
  await expect(page.getByText('暂无数据')).toBeVisible()
  await expect.poll(() => tenantAuthCalls).toBe(0)
  // Then 保存通用租户列表的空状态截图，覆盖桌面和 Pad。
  if (testInfo.project.name === 'chromium' || testInfo.project.name.includes('pad')) {
    await page.screenshot({ path: `artifacts/frontend-visual-captures/tenant-management-${testInfo.project.name}.png`, fullPage: true })
  }

  // When 从通用列表新建租户并填写字段。
  await page.getByRole('button', { name: '新建' }).click()
  await expect(page).toHaveURL(/\/platform\/tenants\/new$/)
  await expect(page.getByTestId('document-form')).toBeVisible()
  await page.getByRole('textbox', { name: '租户编码' }).fill('acme')
  await page.getByRole('textbox', { name: '租户名称' }).fill('Acme 制造')
  await page.getByTestId('document-save').click()

  // Then 通用表单展示一次性初始化凭据，并可展开查看数据库信息。
  await expect(page.getByTestId('one-time-credential')).toContainText('tenant-one-time-token')
  await expect(page).toHaveURL(/\/platform\/tenants\/3408516e-0b8a-4d46-a4c2-7435c4c90f31(?:\?.*)?$/)
  await expect(page.getByTestId('document-edit')).toBeVisible()
  await expect(page.getByTestId('document-edit')).toBeEnabled()
  await expect(page.getByText('租户 · acme', { exact: true })).toBeVisible()

  // When 管理员编辑已开通租户的名称。
  await page.getByTestId('document-edit').click()
  await page.getByRole('textbox', { name: '租户编码' }).fill('acme-global')
  await page.getByRole('textbox', { name: '租户名称' }).fill('Acme 精密制造')
  await page.getByTestId('document-save').click()

  // Then 编码和名称均已更新，数据库名和生命周期状态不变；标签标题使用新编码。
  await expect(page.getByTestId('readonly-field-tenant_code')).toHaveText('acme-global')
  await expect(page.getByTestId('readonly-field-tenant_name')).toHaveText('Acme 精密制造')
  await expect(page.getByText('租户 · acme-global', { exact: true })).toBeVisible()
  await page.getByTestId('form-more-toggle').click()
  await expect(page.getByText('ztx_t_3408516e')).toBeVisible()

  // When 返回通用列表并打开租户编码对应的通用详情表单。
  await page.goto('/platform/tenants')
  await page.getByRole('button', { name: 'acme-global', exact: true }).click()

  // Then 通过标识字段导航到该租户详情，数据库与生命周期状态仍由 Metadata 表单展示。
  await expect(page).toHaveURL(/\/platform\/tenants\/3408516e-0b8a-4d46-a4c2-7435c4c90f31(?:\?.*)?$/)
  await expect(page.getByTestId('readonly-field-tenant_code')).toHaveText('acme-global')
  await page.getByTestId('form-more-toggle').click()
  await expect(page.getByText('ztx_t_3408516e')).toBeVisible()

  // When 返回通用列表并停用租户。
  await page.goto('/platform/tenants')
  await expect(page.getByText('acme-global', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '停用', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('停用后')
  await page.getByRole('dialog').getByRole('button', { name: '停用', exact: true }).click()

  // Then 停用后的租户仅显示启用操作；启用后恢复已启用状态。
  await expect(page.getByText('已停用', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '启用', exact: true }).click()
  await expect(page.getByText('已启用', { exact: true })).toBeVisible()
})

test('通用租户列表为失败租户提供重试操作和新凭据', async ({ page }) => {
  // Given 平台管理员登录，租户数据库初始化失败。
  let tenant: Record<string, unknown> = {
    id: '9e91e0a7-0b8a-4d46-a4c2-7435c4c90f31',
    code: 'failed-customer',
    name: '初始化失败的客户',
    status: 'FAILED',
    databaseName: 'ztx_9e91e0a7',
    lastError: '迁移失败',
  }
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(platformAdmin),
  }))
  const tenantDocument = () => ({
    id: tenant.id,
    tenant_code: tenant.code,
    tenant_name: tenant.name,
    status: tenant.status,
    database_name: tenant.databaseName,
    last_error: tenant.lastError,
  })
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Platform Tenant'), async route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname)
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [tenantDocument()], total: 1, page: 1, pageSize: 0 }),
      })
      return
    }
    const action = pathname.split('/').at(-1)
    if (route.request().method() === 'POST' && action === 'retry') {
      tenant = { ...tenant, status: 'ACTIVE', lastError: null }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ tenant, setupToken: 'retry-one-time-token' }),
      })
      return
    }
    await route.fallback()
  })

  // When 平台管理员在通用列表中重试开通。
  await page.goto('/platform/tenants')
  await page.getByRole('button', { name: '重试开通', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('重新执行')
  await page.getByRole('dialog').getByRole('button', { name: '重试开通', exact: true }).click()

  // Then 列表刷新状态并展示本次新签发的一次性凭据。
  await expect(page.getByText('已启用', { exact: true })).toBeVisible()
  await expect(page.getByTestId('one-time-credential')).toContainText('retry-one-time-token')
  await expect(page.getByRole('button', { name: '复制凭据' })).toBeVisible()
})

test('通用租户列表区分加载状态与真实空列表', async ({ page }) => {
  // Given 租户列表请求尚未返回，平台管理员会话有效。
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(platformAdmin),
  }))
  let releaseLoad!: () => void
  const loadGate = new Promise<void>(resolve => { releaseLoad = resolve })
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Platform Tenant'), async route => {
    await loadGate
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) })
  })

  // When 打开租户列表且 API 请求未完成。
  await page.goto('/platform/tenants')
  await expect(page.getByRole('status', { name: '正在加载列表' })).toBeVisible()
  await expect(page.getByText('暂无数据')).toHaveCount(0)

  // When 平台租户 API 返回空列表。
  releaseLoad()

  // Then 显示通用列表的真实空状态。
  await expect(page.getByText('暂无数据')).toBeVisible()
})

test('通用租户列表的长接口错误信息能够换行', async ({ page }) => {
  // Given 平台租户 API 返回长错误信息。
  const longMessage = 'Provisioning failed: migration reference ' + 'migration_2026_12_15_customer_schema_validation_'.repeat(4)
  await page.route('**/api/v1/platform/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(platformAdmin),
  }))
  await page.route(url => decodeURIComponent(url.pathname).startsWith('/api/v1/platform/documents/Platform Tenant'), route => route.fulfill({
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'TENANT_LIST_FAILED', message: longMessage } }),
  }))

  // When 租户列表读取失败。
  await page.goto('/platform/tenants')

  // Then 通用错误状态完整显示信息，且不显示空列表。
  await expect(page.getByText(longMessage)).toBeVisible()
  await expect(page.getByText('暂无数据')).toHaveCount(0)
})
