import { afterEach, describe, expect, it, vi } from 'vitest'
import { DocumentClient } from './document-client'
import {
  getFieldOptionOptions,
  getOptionLabel,
  invalidateOptionDictionaries,
  loadFieldOptionDictionaries,
  loadOptionDictionary,
} from './option-dictionaries'

afterEach(() => {
  vi.unstubAllGlobals()
  invalidateOptionDictionaries()
  invalidateOptionDictionaries(undefined, 'platform')
})

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

describe('tenant-maintained option dictionaries', () => {
  it('loads dictionary items through generic document APIs and keeps stable values', async () => {
    // Given 一个租户维护的采购订单状态字典，包含启用和停用选项。
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: 'dictionary-1', dictionary_code: 'purchase_order_status' }],
        total: 1,
        page: 1,
        pageSize: 100,
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'dictionary-1',
        items: [
          { value: 'Draft', label: '未审核', status: 'Active' },
          { value: 'Open', label: '打开', status: 'Active' },
          { value: 'Closed', label: '关闭', status: 'Active' },
          { value: 'Cancelled', label: '取消', status: 'Active' },
          { value: 'Hidden', label: '已隐藏', status: 'Disabled' },
        ],
      }))
    vi.stubGlobal('fetch', fetchMock)

    // When 通用列表和通用表单运行时读取这个字典。
    const options = await loadOptionDictionary('purchase_order_status', new DocumentClient())

    // Then 显示名称来自字典档案，停用项仍显示历史标签但不能重新选择。
    expect(options).toEqual([
      { value: 'Draft', label: '未审核', disabled: false },
      { value: 'Open', label: '打开', disabled: false },
      { value: 'Closed', label: '关闭', disabled: false },
      { value: 'Cancelled', label: '取消', disabled: false },
      { value: 'Hidden', label: '已隐藏', disabled: true },
    ])
    expect(getOptionLabel('purchase_order_status', 'Draft', 'tenant')).toBe('未审核')
    expect(getOptionLabel('purchase_order_status', 'Unknown', 'tenant')).toBe('Unknown')
    expect(getFieldOptionOptions('purchase_order_status', [], {}, 'tenant')).toEqual(options)
    // Then 筛选允许查找历史单据上的停用值，但编辑表单仍保持停用不可选。
    expect(getFieldOptionOptions('purchase_order_status', [], { includeDisabled: true }, 'tenant')).toEqual([
      { value: 'Draft', label: '未审核' },
      { value: 'Open', label: '打开' },
      { value: 'Closed', label: '关闭' },
      { value: 'Cancelled', label: '取消' },
      { value: 'Hidden', label: '已隐藏' },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/documents/Option%20Dictionary?')
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/api/v1/documents/Option%20Dictionary/dictionary-1')
  })

  it('keeps platform and tenant dictionaries isolated even when their codes match', async () => {
    // Given 平台与企业分别维护相同编码的字典，显示名称不同。
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: 'tenant-dict', dictionary_code: 'shared_status' }], total: 1, page: 1, pageSize: 100,
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'tenant-dict', items: [{ value: 'ACTIVE', label: '企业启用', status: 'Active' }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: 'platform-dict', dictionary_code: 'shared_status' }], total: 1, page: 1, pageSize: 100,
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'platform-dict', items: [{ value: 'ACTIVE', label: '平台启用', status: 'Active' }],
      }))
    vi.stubGlobal('fetch', fetchMock)
    const platformClient = new DocumentClient('/api/v1/platform', 'platform')

    // When 分别从两个作用域加载相同编码的字典。
    await loadOptionDictionary('shared_status', new DocumentClient())
    await loadOptionDictionary('shared_status', platformClient)

    // Then 两个作用域各自请求自己的 Runtime，缓存和标签互不覆盖。
    expect(getOptionLabel('shared_status', 'ACTIVE', 'tenant')).toBe('企业启用')
    expect(getOptionLabel('shared_status', 'ACTIVE', 'platform')).toBe('平台启用')
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/documents/Option%20Dictionary?')
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain('/api/v1/platform/documents/Option%20Dictionary?')
  })

  it('does not let an in-flight request restore stale labels after a tenant cache reset', async () => {
    // Given 旧租户字典请求仍在途，用户随后登录到另一个租户并清空缓存。
    let resolveOldList!: (response: Response) => void
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>(resolve => { resolveOldList = resolve }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: 'new-dictionary', dictionary_code: 'record_status' }],
        total: 1,
        page: 1,
        pageSize: 100,
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'new-dictionary',
        items: [{ value: 'Active', label: '在用', status: 'Active' }],
      }))
    vi.stubGlobal('fetch', fetchMock)

    // When 新租户字典先加载完成，旧租户的列表响应随后才返回。
    const source = new DocumentClient()
    const oldLoad = loadOptionDictionary('record_status', source)
    invalidateOptionDictionaries()
    const newLoad = loadOptionDictionary('record_status', source)
    const newOptions = await newLoad
    resolveOldList(jsonResponse({
      items: [{ id: 'old-dictionary', dictionary_code: 'record_status' }],
      total: 1,
      page: 1,
      pageSize: 100,
    }))
    const oldResult = await oldLoad

    // Then 迟到的旧请求复用最新租户结果，不能覆盖新租户标签。
    expect(newOptions).toEqual([{ value: 'Active', label: '在用', disabled: false }])
    expect(oldResult).toEqual(newOptions)
    expect(getOptionLabel('record_status', 'Active', 'tenant')).toBe('在用')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('preloads root and child-field dictionaries once and refreshes after invalidation', async () => {
    // Given 主表字段与子表字段引用同一个租户字典。
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: 'dictionary-1', dictionary_code: 'record_status' }],
        total: 1,
        page: 1,
        pageSize: 100,
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'dictionary-1',
        items: [{ value: 'Active', label: '启用', status: 'Active' }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        items: [{ id: 'dictionary-1', dictionary_code: 'record_status' }],
        total: 1,
        page: 1,
        pageSize: 100,
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'dictionary-1',
        items: [{ value: 'Active', label: '在用', status: 'Active' }],
      }))
    vi.stubGlobal('fetch', fetchMock)

    // When 通用表单预加载字段字典，然后用户保存了字典档案并触发缓存失效。
    await loadFieldOptionDictionaries([
      { dictionary: 'record_status', childFields: [{ dictionary: 'record_status' }] },
    ], new DocumentClient())
    expect(getOptionLabel('record_status', 'Active', 'tenant')).toBe('启用')
    invalidateOptionDictionaries('record_status')
    await loadOptionDictionary('record_status', new DocumentClient())

    // Then 相同字典仅加载一次，失效后重新获取最新标签。
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(getOptionLabel('record_status', 'Active', 'tenant')).toBe('在用')
  })
})
