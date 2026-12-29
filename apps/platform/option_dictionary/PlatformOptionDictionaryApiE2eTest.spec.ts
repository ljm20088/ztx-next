import { expect, test } from '@playwright/test'

test('平台字典 API 通过平台 Runtime 提供 Metadata 并保护系统字典', async ({ request }) => {
  // Given 平台管理员已完成初始化并持有有效的平台会话。
  // When 读取平台字典 Metadata。
  const metadataResponse = await request.get('/api/v1/platform/metadata/Option%20Dictionary')
  expect(metadataResponse.status()).toBe(200)
  const metadataBody = await metadataResponse.json()
  expect(metadataBody.metadata.scope).toBe('platform')
  expect(metadataBody.metadata.table).toBe('platform.option_dictionary')

  // When 读取平台租户 Metadata。
  const tenantMetadataResponse = await request.get('/api/v1/platform/metadata/Platform%20Tenant')
  expect(tenantMetadataResponse.status()).toBe(200)
  const tenantMetadataBody = await tenantMetadataResponse.json()
  const statusField = tenantMetadataBody.metadata.fields.find(
    (field: { name: string }) => field.name === 'status',
  )
  expect(statusField.dictionary).toBe('platform_tenant_status')
  expect(statusField.readOnly).toBe(true)

  // When 定位平台租户生命周期系统字典并尝试删除。
  const listResponse = await request.get(
    '/api/v1/platform/documents/Option%20Dictionary?page=1&pageSize=100',
  )
  expect(listResponse.status()).toBe(200)
  const listBody = await listResponse.json()
  const systemDictionary = listBody.items.find(
    (item: { dictionary_code: string }) => item.dictionary_code === 'platform_tenant_status',
  )
  expect(systemDictionary).toBeDefined()

  const deleteResponse = await request.delete(
    `/api/v1/platform/documents/Option%20Dictionary/${systemDictionary.id}`,
    { data: { version: systemDictionary.version ?? 1 } },
  )
  expect(deleteResponse.status()).toBe(409)

  // Then 系统字典仍可通过平台 Runtime 读取。
  const readResponse = await request.get(
    `/api/v1/platform/documents/Option%20Dictionary/${systemDictionary.id}`,
  )
  expect(readResponse.status()).toBe(200)
  expect((await readResponse.json()).dictionary_code).toBe('platform_tenant_status')
})

test('平台字典 API 支持 Runtime CRUD、乐观锁和持久化', async ({ request }) => {
  // Given 平台管理员已登录，创建本次验收专用字典。
  const dictionaryCode = `ci_platform_api_${Date.now()}`
  const createResponse = await request.post('/api/v1/platform/documents/Option%20Dictionary', {
    data: {
      dictionary_code: dictionaryCode,
      dictionary_name: 'CI 平台 API 验收',
      description: '验证 Runtime CRUD 与乐观锁',
      items: [{ value: 'ON', label: '开启', status: 'Active' }],
    },
  })
  expect(createResponse.ok()).toBeTruthy()
  const created = await createResponse.json()
  expect(created.dictionary_code).toBe(dictionaryCode)
  expect(created.items).toHaveLength(1)
  const itemId = created.items[0].id
  const initialVersion = created.version

  // When 通过 Runtime 单独读取创建的字典。
  const readResponse = await request.get(
    `/api/v1/platform/documents/Option%20Dictionary/${created.id}`,
  )
  expect(readResponse.status()).toBe(200)
  const persisted = await readResponse.json()
  expect(persisted.dictionary_code).toBe(dictionaryCode)
  expect(persisted.items[0].id).toBe(itemId)
  expect(persisted.items[0].label).toBe('开启')

  // When 使用当前版本更新主表和明细。
  const updateResponse = await request.put(
    `/api/v1/platform/documents/Option%20Dictionary/${created.id}`,
    {
      data: {
        version: initialVersion,
        dictionary_code: dictionaryCode,
        dictionary_name: 'CI 平台 API 验收',
        description: '已更新',
        items: [{ id: itemId, value: 'ON', label: '已开启', status: 'Active' }],
      },
    },
  )
  expect(updateResponse.ok()).toBeTruthy()
  const updated = await updateResponse.json()
  expect(updated.version).toBeGreaterThan(initialVersion)

  // When 使用过期版本再次更新。
  const staleResponse = await request.put(
    `/api/v1/platform/documents/Option%20Dictionary/${created.id}`,
    {
      data: {
        version: initialVersion,
        dictionary_code: dictionaryCode,
        dictionary_name: 'CI 平台 API 验收',
        description: '过期版本不应覆盖',
        items: [{ id: itemId, value: 'ON', label: '过期修改', status: 'Active' }],
      },
    },
  )
  expect(staleResponse.status()).toBe(409)

  // Then 删除后列表中不再出现该字典。
  const deleteResponse = await request.delete(
    `/api/v1/platform/documents/Option%20Dictionary/${created.id}`,
    { data: { version: updated.version } },
  )
  expect(deleteResponse.ok()).toBeTruthy()
  const finalListResponse = await request.get(
    '/api/v1/platform/documents/Option%20Dictionary?page=1&pageSize=100',
  )
  expect(finalListResponse.status()).toBe(200)
  const finalList = await finalListResponse.json()
  expect(finalList.items.some((item: { dictionary_code: string }) => item.dictionary_code === dictionaryCode)).toBe(false)
})
test('平台租户 API 支持列表、停用与启用，并即时撤销和恢复租户会话', async ({ request }) => {
  // Given：平台管理员已登录，CI 已创建并初始化租户管理员。
  const tenantId = process.env.ZTX_PLATFORM_TENANT_ID
  const tenantCode = process.env.ZTX_PLATFORM_TENANT_CODE
  const tenantCookie = process.env.ZTX_TENANT_AUTH_COOKIE
  expect(tenantId).toBeTruthy()
  expect(tenantCode).toBeTruthy()
  expect(tenantCookie).toContain('ztx_tenant_session=')

  const tenantSession = await request.newContext({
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
