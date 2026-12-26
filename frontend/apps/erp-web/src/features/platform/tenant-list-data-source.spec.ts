import { describe, expect, it, vi } from 'vitest'
import { createTenantListDataSource, type PlatformTenant } from './tenant-list-data-source'

const tenants: PlatformTenant[] = [
  { id: '2', code: 'beta', name: 'Beta 工业', status: 'INACTIVE', databaseName: 'ztx_beta', lastError: null },
  { id: '1', code: 'acme', name: 'Acme 精密', status: 'ACTIVE', databaseName: 'ztx_acme', lastError: null },
  { id: '3', code: 'acme-dev', name: 'Acme 测试', status: 'FAILED', databaseName: 'ztx_acme_dev', lastError: '迁移失败' },
]

describe('租户 Metadata 列表数据源', () => {
  it('从平台租户接口读取数据并归一化状态显示字段', async () => {
    const fetchTenants = vi.fn().mockResolvedValue({ items: tenants })
    const source = createTenantListDataSource(fetchTenants)

    const result = await source.list('platform_tenant', { page: 1, pageSize: 20 })

    expect(fetchTenants).toHaveBeenCalledOnce()
    expect(result.total).toBe(3)
    expect(result.items[0]).toMatchObject({
      id: '2',
      database_name: 'ztx_beta',
      status_display: '已停用',
    })
    expect(result.items[2]?.last_error).toBe('迁移失败')
  })

  it('按 Metadata 筛选、排序和分页返回列表结果', async () => {
    const source = createTenantListDataSource(async () => ({ items: tenants }))

    const result = await source.list('platform_tenant', {
      page: 1,
      pageSize: 1,
      sortField: 'code',
      sortDirection: 'asc',
      filters: {
        type: 'group',
        logic: 'and',
        children: [{ type: 'condition', field: 'code', operator: 'contains', value: 'acme' }],
      },
    })

    expect(result.total).toBe(2)
    expect(result.page).toBe(1)
    expect(result.pageSize).toBe(1)
    expect(result.items.map(item => item.code)).toEqual(['acme'])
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
})
