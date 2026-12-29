import { describe, expect, it, vi } from 'vitest'
import { createListMetadataLoader } from './list-metadata-lifecycle'

describe('list-metadata-lifecycle', () => {
  it('同一 DocType 的并发请求复用进行中的 Metadata 请求', async () => {
    // Given 同一个 DocType 被两个加载入口同时请求
    const loader = createListMetadataLoader()
    let resolveMetadata!: (value: { metadata: Record<string, unknown> }) => void
    const fetchMetadata = vi.fn(() => new Promise<{ metadata: Record<string, unknown> }>(resolve => {
      resolveMetadata = resolve
    }))
    // When 两个入口并发加载相同 DocType
    const first = loader.load('Purchase Order', fetchMetadata)
    const second = loader.load('purchase_order', fetchMetadata)
    // Then 底层只发起一次请求
    expect(fetchMetadata).toHaveBeenCalledTimes(1)
    resolveMetadata({ metadata: { doctype: 'Purchase Order' } })
    await expect(Promise.all([first, second])).resolves.toEqual([
      { metadata: { doctype: 'Purchase Order' } },
      { metadata: { doctype: 'Purchase Order' } },
    ])
  })

  it('不同 DocType 的 Metadata 请求相互独立', async () => {
    // Given 两个不同 DocType 的 Metadata 请求
    const loader = createListMetadataLoader()
    const fetchMetadata = vi.fn(async (doctype: string) => ({ metadata: { doctype } }))
    // When 分别加载两个 DocType
    const purchase = loader.load('Purchase Order', fetchMetadata)
    const supplier = loader.load('Supplier', fetchMetadata)
    // Then 两个请求分别执行并返回各自的 Metadata
    await expect(Promise.all([purchase, supplier])).resolves.toEqual([
      { metadata: { doctype: 'Purchase Order' } },
      { metadata: { doctype: 'Supplier' } },
    ])
    expect(fetchMetadata).toHaveBeenCalledTimes(2)
  })

  it('Metadata 请求失败后允许再次请求', async () => {
    // Given 第一次 Metadata 请求失败
    const loader = createListMetadataLoader()
    const fetchMetadata = vi.fn()
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce({ metadata: { doctype: 'Supplier' } })
    // When 首次失败后重试
    await expect(loader.load('Supplier', fetchMetadata)).rejects.toThrow('network error')
    const retried = await loader.load('Supplier', fetchMetadata)
    // Then 第二次请求成功且底层执行两次
    expect(retried).toEqual({ metadata: { doctype: 'Supplier' } })
    expect(fetchMetadata).toHaveBeenCalledTimes(2)
  })
})
