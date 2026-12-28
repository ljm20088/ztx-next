import { describe, expect, it, vi } from 'vitest'
import { createFetchFromLinkBehavior } from './fetch-from-link'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

describe('createFetchFromLinkBehavior', () => {
  // 场景：连续切换关联记录时，较早请求的迟到响应不能覆盖较新的选择。
  it('忽略同一关联字段的过期请求响应', async () => {
    const first = deferred<Record<string, unknown>>()
    const second = deferred<Record<string, unknown>>()
    const fetchValues = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const record = { supplier: 'SUP-B', payment_terms: '' }
    const behavior = createFetchFromLinkBehavior({ getDocumentGeneration: () => 1 })
    // Given 第一次供应商请求已经发出
    const firstRequest = behavior.fetch('supplier', record, 'supplier', 'SUP-A', [{ name: 'payment_terms' }], () => fetchValues())
    // When 用户改选另一供应商并发出第二次请求
    const secondRequest = behavior.fetch('supplier', record, 'supplier', 'SUP-B', [{ name: 'payment_terms' }], () => fetchValues())
    second.resolve({ payment_terms: '预付 50%' })
    await secondRequest
    first.resolve({ payment_terms: '月结 30 天' })
    await firstRequest
    // Then 只有最后一次选择的结果生效
    expect(record.payment_terms).toBe('预付 50%')
  })

  // 场景：自动带出请求期间用户手动编辑目标字段时，迟到响应不能覆盖手动输入。
  it('用户手动修改后忽略尚未返回的自动带出值', async () => {
    const pending = deferred<Record<string, unknown>>()
    const record = { supplier: 'SUP-A', payment_terms: '' }
    const behavior = createFetchFromLinkBehavior({
      getDocumentGeneration: () => currentGeneration,
    })
    // Given 自动带出请求已经发出
    const request = behavior.fetch('supplier', record, 'supplier', 'SUP-A', [{ name: 'payment_terms' }], () => pending.promise)
    // When 用户在请求返回前手动修改目标字段
    record.payment_terms = '用户自定义'
    behavior.markManual(record, 'payment_terms')
    pending.resolve({ payment_terms: '月结 30 天' })
    await request
    // Then 用户输入保持不变
    expect(record.payment_terms).toBe('用户自定义')
  })

  // 场景：切换单据后，旧单据尚未完成的自动带出响应不能写入当前单据。
  it('单据切换后忽略旧单据的迟到响应', async () => {
    const pending = deferred<Record<string, unknown>>()
    let currentGeneration = 1
    const record = { supplier: 'SUP-A', payment_terms: '' }
    const behavior = createFetchFromLinkBehavior({
      getDocumentGeneration: () => currentGeneration,
    })
    // Given 旧单据的自动带出请求已经发出
    const request = behavior.fetch('supplier', record, 'supplier', 'SUP-A', [{ name: 'payment_terms' }])
    // When 用户切换到另一张单据
    currentGeneration = 2
    behavior.reset()
    pending.resolve({ payment_terms: '月结 30 天' })
    await request
    // Then 旧响应不再修改旧单据数据
    expect(record.payment_terms).toBe('')
  })

  // 场景：明细行删除后，该行未完成的自动带出请求不能写入已删除行或影响其他行。
  it('明细行删除后忽略该行的迟到响应', async () => {
    const pending = deferred<Record<string, unknown>>()
    const removed = { item: 'ITEM-A', warehouse: '' }
    const other = { item: 'ITEM-B', warehouse: '' }
    const behavior = createFetchFromLinkBehavior({
      fetchValues: () => pending.promise,
      isCurrentDocument: () => true,
    })
    // Given 两条明细行中的第一行自动带出请求已经发出
    const request = behavior.fetch('items.row-a.item', removed, 'item', 'ITEM-A', [{ name: 'warehouse' }], () => pending.promise)
    // When 删除第一行并使该行请求失效
    behavior.invalidate('items.row-a.item')
    pending.resolve({ warehouse: 'WH-01' })
    await request
    // Then 已删除行和其他行均不受迟到响应影响
    expect(removed.warehouse).toBe('')
    expect(other.warehouse).toBe('')
  })
})
