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
