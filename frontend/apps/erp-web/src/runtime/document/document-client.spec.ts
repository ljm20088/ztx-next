import { afterEach, describe, expect, it, vi } from 'vitest'
import { DocumentClient } from './document-client'

afterEach(() => vi.unstubAllGlobals())

describe('DocumentClient', () => {
  // 场景：列表查询的分页、筛选、排序和搜索应统一编码到服务端请求。
  it('将列表查询条件交给服务端执行', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], total: 0, page: 2, pageSize: 20 }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new DocumentClient()
    await client.list('Purchase Order', {
      page: 2, pageSize: 20, search: 'ACME & Sons',
      filterField: 'status', filterValue: 'Draft',
      sortField: 'order_date', sortDirection: 'desc',
      filters: { type: 'group', logic: 'or', children: [{ type: 'group', logic: 'and', children: [{ type: 'condition', field: 'status', operator: 'eq', value: 'Draft' }] }] },
    })
    const url = String(fetchMock.mock.calls[0]?.[0])
    expect(url).toContain('/api/v1/documents/Purchase%20Order?')
    expect(url).toContain('search=ACME+%26+Sons')
    expect(url).toContain('filterField=status')
    expect(url).toContain('sortDirection=desc')
    expect(decodeURIComponent(url)).toContain('"logic":"or"')
  })

  // 场景：通用删除必须携带当前版本并接受 204 No Content。
  it('删除单据时携带版本号并处理无响应正文', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new DocumentClient()

    await expect(client.delete('Supplier', 'supplier-1', 3)).resolves.toBeUndefined()

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/documents/Supplier/supplier-1')
    expect(init.method).toBe('DELETE')
    expect(init.body).toBe(JSON.stringify({ version: 3 }))
  })

  // 场景：单据读写与关联选择应经过同一个 Document Client。
  it('统一创建、读取、更新单据并搜索关联选项', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'doc-1', version: 1 }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'doc-1', version: 1 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'doc-1', version: 2 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: 'supplier-1', label: '供应商甲' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new DocumentClient()
    await client.create('Purchase Order', { supplier: 'supplier-1' })
    await client.get('Purchase Order', 'doc-1')
    await client.update('Purchase Order', 'doc-1', { version: 1, supplier: 'supplier-1' })
    const options = await client.searchReferences('Supplier', '供应商', 20, {
      sourceDoctype: 'Purchase Order',
      sourceField: 'supplier',
      sourceValues: { region: '华东' },
    })
    expect(options.items[0]?.label).toBe('供应商甲')
    const referenceUrl = String(fetchMock.mock.calls[3]?.[0])
    expect(referenceUrl).toContain('sourceDoctype=Purchase+Order')
    expect(referenceUrl).toContain('sourceField=supplier')
    expect(decodeURIComponent(referenceUrl)).toContain('"region":"华东"')
    expect(fetchMock.mock.calls.map(call => (call[1] as RequestInit | undefined)?.method ?? 'GET'))
      .toEqual(['POST', 'GET', 'PATCH', 'GET'])
  })

  // 场景：平台字典请求必须使用平台 Runtime 前缀，并保持独立作用域标识。
  it('为平台控制面使用独立的 Document Runtime API 前缀', async () => {
    // Given 一个指向平台控制面的 DocumentClient。
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [], total: 0, page: 1, pageSize: 20,
    }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new DocumentClient('/api/v1/platform', 'platform')

    // When 读取平台字典列表。
    await client.list('Option Dictionary', { page: 1, pageSize: 20 })

    // Then 请求进入平台 Runtime，且客户端保留平台作用域标识。
    expect(client.scopeKey).toBe('platform')
    expect(String(fetchMock.mock.calls[0]?.[0]))
      .toContain('/api/v1/platform/documents/Option%20Dictionary?')
  })

  // 场景：Fetch From 只通过服务端专用接口读取 Metadata 声明的关联字段。
  it('按来源 DocType 和 Link 字段读取关联带出值', async () => {
    // Given 服务端返回当前 Link 映射允许带出的字段。
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      values: { payment_terms: '月结 30 天' },
    }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new DocumentClient()

    // When 读取 Supplier 的 Fetch From 字段。
    const result = await client.fetchReferenceValues('Supplier', 'supplier-1', {
      sourceDoctype: 'Purchase Order',
      sourceField: 'supplier',
      sourceValues: { region: '华东' },
    })

    // Then 请求包含来源上下文，结果不需要读取整个供应商档案。
    expect(result.values).toEqual({ payment_terms: '月结 30 天' })
    const url = String(fetchMock.mock.calls[0]?.[0])
    expect(url).toContain('/api/v1/references/Supplier/supplier-1/fetch?')
    expect(url).toContain('sourceDoctype=Purchase+Order')
    expect(url).toContain('sourceField=supplier')
    expect(decodeURIComponent(url)).toContain('"region":"华东"')
  })
})
