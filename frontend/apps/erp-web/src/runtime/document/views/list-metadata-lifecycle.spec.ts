import { describe, expect, it, vi } from 'vitest'
import { createListMetadataLoader } from './list-metadata-lifecycle'

describe('list-metadata-lifecycle', () => {
  it('同一数据源的同一 DocType 并发请求复用 Metadata 请求', async () => {
    // Given 同一数据源的同一个 DocType 被两个入口同时请求
    const loader = createListMetadataLoader()
    const source = {}
    let resolveMetadata!: (value: { metadata: Record<string, unknown> }) => void
    const fetchMetadata = vi.fn(() => new Promise<{ metadata: Record<string, unknown> }>(resolve => {
      resolveMetadata = resolve
    }))
    // When 两个入口并发加载名称不同但标识相同的 DocType
    const first = loader.load('Purchase Order', source, fetchMetadata)
    const second = loader.load('purchase_order', source, fetchMetadata)
    // Then 底层只发起一次请求
    expect(fetchMetadata).toHaveBeenCalledTimes(1)
    resolveMetadata({ metadata: { doctype: 'Purchase Order' } })
    await expect(Promise.all([first, second])).resolves.toEqual([
      { metadata: { doctype: 'Purchase Order' } },
      { metadata: { doctype: 'Purchase Order' } },
    ])
  })

  it('同一数据源的不同 DocType 请求相互独立', async () => {
    // Given 同一数据源需要加载两个不同 DocType 的 Metadata
    const loader = createListMetadataLoader()
    const source = {}
    const fetchMetadata = vi.fn(async (doctype: string) => ({ metadata: { doctype } }))
    // When 分别加载两个 DocType
    const purchase = loader.load('Purchase Order', source, fetchMetadata)
    const supplier = loader.load('Supplier', source, fetchMetadata)
    // Then 两个请求分别执行并返回各自的 Metadata
    await expect(Promise.all([purchase, supplier])).resolves.toEqual([
      { metadata: { doctype: 'Purchase Order' } },
      { metadata: { doctype: 'Supplier' } },
    ])
    expect(fetchMetadata).toHaveBeenCalledTimes(2)
  })

  it('不同数据源的相同 DocType 不复用 Metadata 请求', async () => {
    // Given 两个数据源分别为同一个 DocType 提供不同 Metadata
    const loader = createListMetadataLoader()
    const firstSource = {}
    const secondSource = {}
    const firstFetch = vi.fn(async () => ({ metadata: { doctype: 'Purchase Order', source: 'tenant' } }))
    const secondFetch = vi.fn(async () => ({ metadata: { doctype: 'Purchase Order', source: 'platform' } }))
    // When 两个数据源并发加载同一个 DocType
    const [tenant, platform] = await Promise.all([
      loader.load('Purchase Order', firstSource, firstFetch),
      loader.load('Purchase Order', secondSource, secondFetch),
    ])
    // Then 各自调用自己的 Metadata 提供者，不会混用定义
    expect(tenant.metadata.source).toBe('tenant')
    expect(platform.metadata.source).toBe('platform')
    expect(firstFetch).toHaveBeenCalledTimes(1)
    expect(secondFetch).toHaveBeenCalledTimes(1)
  })

  it('Metadata 请求失败后允许同一数据源再次请求', async () => {
    // Given 第一次 Metadata 请求失败
    const loader = createListMetadataLoader()
    const source = {}
    const fetchMetadata = vi.fn()
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce({ metadata: { doctype: 'Supplier' } })
    // When 首次失败后重试
    await expect(loader.load('Supplier', source, fetchMetadata)).rejects.toThrow('network error')
    const retried = await loader.load('Supplier', source, fetchMetadata)
    // Then 第二次请求成功且底层执行两次
    expect(retried).toEqual({ metadata: { doctype: 'Supplier' } })
    expect(fetchMetadata).toHaveBeenCalledTimes(2)
  })
})
