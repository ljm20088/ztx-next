import { describe, expect, it, vi } from 'vitest'
import { createPlatformTenantDataSource, createTenantListDataSource, type PlatformTenant } from './tenant-list-data-source'

const tenants: PlatformTenant[] = [
  { id: '2', code: 'beta', name: 'Beta 工业', status: 'INACTIVE', databaseName: 'ztx_beta', lastError: null, version: 1 },
  { id: '1', code: 'acme', name: 'Acme 精密', status: 'ACTIVE', databaseName: 'ztx_acme', lastError: null, version: 2 },
  { id: '3', code: 'acme-dev', name: 'Acme 测试', status: 'FAILED', databaseName: 'ztx_acme_dev', lastError: '迁移失败', version: 3 },
]

describe('租户 Metadata 列表数据源', () => {
  it('租户生命周期状态只读，但不限制租户编码和名称的创建与编辑', async () => {
    const source = createTenantListDataSource(async () => ({ items: [] }))
    const result = await source.getMetadata('Platform Tenant')
    const metadata = result.metadata as {
      fields: Array<{ name: string; readOnly?: boolean; dictionary?: string }>
      views: { form: { statusField?: string } }
    }

    expect(metadata.views.form.statusField).toBeUndefined()
    expect(metadata.fields.find(field => field.name === 'status')?.readOnly).toBe(true)
    expect(metadata.fields.find(field => field.name === 'status')?.dictionary).toBe('platform_tenant_status')
    expect(source.dictionaries.scopeKey).toBe('platform')
    expect(source.dictionaries).toBe(platformDocumentClient)
    expect(metadata.fields.find(field => field.name === 'tenant_code')?.readOnly).not.toBe(true)
    expect(metadata.fields.find(field => field.name === 'tenant_name')?.readOnly).not.toBe(true)
  })

  it('保留平台租户状态编码，由平台字典提供显示名称', async () => {
    const fetchTenants = vi.fn().mockResolvedValue({ items: tenants })
    const source = createTenantListDataSource(fetchTenants)

    const result = await source.list('platform_tenant', { page: 1, pageSize: 20 })

    expect(fetchTenants).toHaveBeenCalledOnce()
    expect(result.total).toBe(3)
    expect(result.items[0]).toMatchObject({
      id: '2',
      database_name: 'ztx_beta',
      status: 'INACTIVE',
    })
    expect(result.items[0]?.status_display).toBeUndefined()
    expect(result.items[2]?.last_error).toBe('迁移失败')
  })

  it('按 Metadata 筛选、排序和分页返回列表结果', async () => {
    const source = createTenantListDataSource(async () => ({ items: tenants }))

    const result = await source.list('platform_tenant', {
      page: 1,
      pageSize: 1,
      sortField: 'tenant_code',
      sortDirection: 'asc',
      filters: {
        type: 'group',
        logic: 'and',
        children: [{ type: 'condition', field: 'tenant_code', operator: 'contains', value: 'acme' }],
      },
    })

    expect(result.total).toBe(2)
    expect(result.page).toBe(1)
    expect(result.pageSize).toBe(1)
    expect(result.items.map(item => item.tenant_code)).toEqual(['acme'])
  })

  it('全量分页大小为零时返回完整筛选结果', async () => {
    const source = createTenantListDataSource(async () => ({ items: tenants }))

    const result = await source.list('platform_tenant', {
      page: 1,
      pageSize: 0,
      filters: {
        type: 'group',
        logic: 'and',
        children: [{ type: 'condition', field: 'status', operator: 'eq', value: 'FAILED' }],
      },
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]?.last_error).toBe('迁移失败')
  })

  it('平台租户列表请求遵守 Runtime 的分页上限', async () => {
    const request = vi.fn(async () => ({
      items: [{
        id: '1',
        tenant_code: 'acme',
        tenant_name: 'Acme 精密',
        status: 'ACTIVE',
        database_name: 'ztx_t_3408516e',
        last_error: null,
        version: 2,
      }],
    }))
    const source = createPlatformTenantDataSource(request)

    await source.list('Platform Tenant', { page: 1, pageSize: 0 })

    expect(request).toHaveBeenCalledWith(
      '/api/v1/platform/documents/Platform%20Tenant?page=1&pageSize=0',
    )
  })

  it('为通用表单返回租户 Document 和一次性初始化凭据', async () => {
    const request = vi.fn(async <T>(path: string, method = 'GET', payload?: unknown): Promise<T> => {
      expect(path).toBe('/api/v1/platform/documents/Platform%20Tenant/actions/create')
      expect(method).toBe('POST')
      expect(payload).toEqual({ code: 'acme', name: 'Acme 精密' })
      return { tenant: tenants[1], setupToken: 'one-time-setup-token' } as T
    })
    const source = createPlatformTenantDataSource(request)

    const result = await source.create('Platform Tenant', { tenant_code: 'acme', tenant_name: 'Acme 精密' })

    expect(result).toMatchObject({
      kind: 'created',
      record: { id: '1', tenant_code: 'acme', tenant_name: 'Acme 精密', status: 'ACTIVE' },
      oneTimeCredential: {
        label: '租户管理员一次性初始化凭据（24 小时有效）；请打开 /tenant/login?setup=1 完成设置',
        value: 'one-time-setup-token',
      },
    })
  })

  it('通过通用表单更新租户编码和名称，且不修改数据库名与生命周期状态', async () => {
    const updatedTenant = { ...tenants[1]!, code: 'acme-global', name: 'Acme 精密制造' }
    const request = vi.fn(async <T>(path: string, method?: string, payload?: unknown): Promise<T> => {
      expect(path).toBe('/api/v1/platform/documents/Platform%20Tenant/actions/update')
      expect(method).toBe('POST')
      expect(payload).toEqual({ id: '1', code: 'acme-global', name: 'Acme 精密制造', version: 2 })
      return updatedTenant as T
    })
    const source = createPlatformTenantDataSource(request)

    const result = await source.update('Platform Tenant', '1', {
      id: '1', tenant_code: 'acme-global', tenant_name: 'Acme 精密制造', status: 'INACTIVE', version: 2,
    })

    expect(result).toMatchObject({ id: '1', tenant_code: 'acme-global', tenant_name: 'Acme 精密制造', status: 'ACTIVE', database_name: 'ztx_acme' })
  })

  it('通过通用列表动作适配启用、停用和重试开通 API', async () => {
    const request = vi.fn(async <T>(path: string): Promise<T> => {
      if (path.endsWith('/retry')) {
        return { tenant: tenants[2], setupToken: 'retry-setup-token' } as T
      }
      return tenants[1] as T
    })
    const source = createPlatformTenantDataSource(request)

    const disabled = await source.runAction?.('Platform Tenant', 'disable', { id: '1' })
    const enabled = await source.runAction?.('Platform Tenant', 'enable', { id: '1' })
    const retried = await source.runAction?.('Platform Tenant', 'retry', { id: '3' })

    expect(disabled?.message).toBe('租户已停用')
    expect(enabled?.message).toBe('租户已启用')
    expect(retried?.oneTimeCredential?.value).toBe('retry-setup-token')
    expect(request.mock.calls.map(call => call[0])).toEqual([
      '/api/v1/platform/documents/Platform%20Tenant/actions/disable',
      '/api/v1/platform/documents/Platform%20Tenant/actions/enable',
      '/api/v1/platform/documents/Platform%20Tenant/actions/retry',
    ])
  })
})
