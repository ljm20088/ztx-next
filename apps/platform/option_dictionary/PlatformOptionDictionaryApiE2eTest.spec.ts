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
