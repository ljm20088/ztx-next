import { expect, request as playwrightRequest, test } from '@playwright/test'
test('平台租户 API 支持列表、停用与启用，并即时撤销和恢复租户会话', async ({ request }) => {
  // Given：平台管理员已登录，CI 已创建并初始化租户管理员。
  const tenantId = process.env.ZTX_PLATFORM_TENANT_ID
  const tenantCode = process.env.ZTX_PLATFORM_TENANT_CODE
  const tenantCookie = process.env.ZTX_TENANT_AUTH_COOKIE
  expect(tenantId).toBeTruthy()
  expect(tenantCode).toBeTruthy()
  expect(tenantCookie).toContain('ztx_tenant_session=')

  const tenantSession = await playwrightRequest.newContext({
    baseURL: 'http://127.0.0.1:8080',
    extraHTTPHeaders: { cookie: tenantCookie! },
  })
  try {
    // When：读取租户列表并定位当前租户。
    const listResponse = await request.get(
      '/api/v1/platform/documents/Platform%20Tenant?page=1&pageSize=100',
    )
    expect(listResponse.status()).toBe(200)
    const list = await listResponse.json()
    const tenant = list.items.find((item: { id: string }) => item.id === tenantId)
    expect(tenant).toBeDefined()
    expect(tenant.status).toBe('ACTIVE')

    // When：停用租户。
    const disableResponse = await request.post(
      '/api/v1/platform/documents/Platform%20Tenant/actions/disable',
      { data: { id: tenantId } },
    )
    expect(disableResponse.status()).toBe(200)
    expect((await disableResponse.json()).status).toBe('INACTIVE')

    // Then：停用应立即使现有租户会话失效。
    const disabledSessionResponse = await tenantSession.get('/api/v1/tenant/auth/me')
    expect(disabledSessionResponse.status()).toBe(401)

    // When：重新启用租户。
    const enableResponse = await request.post(
      '/api/v1/platform/documents/Platform%20Tenant/actions/enable',
      { data: { id: tenantId } },
    )
    expect(enableResponse.status()).toBe(200)
    expect((await enableResponse.json()).status).toBe('ACTIVE')

    // Then：重新启用后原租户会话恢复可用。
    const enabledSessionResponse = await tenantSession.get('/api/v1/tenant/auth/me')
    expect(enabledSessionResponse.status()).toBe(200)
    expect((await enabledSessionResponse.json()).tenantCode).toBe(tenantCode)
  } finally {
    await tenantSession.dispose()
  }
})



test('未认证请求不能读取平台租户列表', async () => {
  // Given：不携带平台管理员会话。
  const anonymous = await playwrightRequest.newContext({
    baseURL: 'http://127.0.0.1:8080',
    extraHTTPHeaders: { cookie: '' },
  })
  try {
    // When：请求平台租户列表。
    const response = await anonymous.get(
      '/api/v1/platform/documents/Platform%20Tenant?page=1&pageSize=100',
    )

    // Then：服务端拒绝未认证访问。
    expect(response.status()).toBe(401)
  } finally {
    await anonymous.dispose()
  }
})

test('平台租户 API 校验重复编码、更新与乐观锁', async ({ request }) => {
  // Given：平台管理员已登录，CI 已创建并开通当前租户。
  const tenantId = process.env.ZTX_PLATFORM_TENANT_ID
  const tenantCode = process.env.ZTX_PLATFORM_TENANT_CODE
  expect(tenantId).toBeTruthy()
  expect(tenantCode).toBeTruthy()

  // When：读取租户当前版本。
  const listResponse = await request.get(
    '/api/v1/platform/documents/Platform%20Tenant?page=1&pageSize=100',
  )
  expect(listResponse.status()).toBe(200)
  const list = await listResponse.json()
  const tenant = list.items.find((item: { id: string }) => item.id === tenantId)
  expect(tenant).toBeDefined()
  const initialVersion = tenant.version as number

  // When：使用已存在的租户编码再次创建。
  const duplicateResponse = await request.post(
    '/api/v1/platform/documents/Platform%20Tenant/actions/create',
    { data: { code: tenantCode, name: 'Duplicate CI Tenant' } },
  )

  // Then：重复编码被业务约束拒绝。
  expect(duplicateResponse.status()).toBe(409)
  expect((await duplicateResponse.json()).code).toBe('TENANT_CODE_CONFLICT')

  // When：使用最新版本更新租户名称。
  const updateResponse = await request.post(
    '/api/v1/platform/documents/Platform%20Tenant/actions/update',
    {
      data: {
        id: tenantId,
        code: tenantCode,
        name: 'CI Tenant API Updated',
        version: initialVersion,
      },
    },
  )
  expect(updateResponse.status()).toBe(200)
  const updatedTenant = await updateResponse.json()

  // Then：更新成功且版本递增。
  expect(updatedTenant.name).toBe('CI Tenant API Updated')
  expect(updatedTenant.version).toBeGreaterThan(initialVersion)

  // When：再次使用更新前的旧版本提交修改。
  const staleUpdateResponse = await request.post(
    '/api/v1/platform/documents/Platform%20Tenant/actions/update',
    {
      data: {
        id: tenantId,
        code: tenantCode,
        name: 'Stale CI Tenant Update',
        version: initialVersion,
      },
    },
  )

  // Then：乐观锁拒绝过期版本。
  expect(staleUpdateResponse.status()).toBe(409)
  expect((await staleUpdateResponse.json()).code).toBe('VERSION_CONFLICT')
})
