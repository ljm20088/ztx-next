import { describe, expect, it } from 'vitest'
import { createDetailRowKey, FormRequestLifecycle } from './form-request-lifecycle'

describe('FormRequestLifecycle', () => {
  // 场景：切换单据后，旧单据的 Link 搜索响应不得再被接受。
  it('在单据切换后使旧 Link 搜索请求失效', () => {
    const lifecycle = new FormRequestLifecycle()
    // Given 当前单据中的一个 Link 搜索请求正在执行
    lifecycle.beginDocument()
    const pending = lifecycle.begin('supplier')
    // When 表单开始加载另一张单据
    lifecycle.beginDocument()
    const next = lifecycle.begin('supplier')
    // Then 旧请求失效而新请求仍然有效
    expect(lifecycle.isCurrent(pending)).toBe(false)
    expect(lifecycle.isCurrent(next)).toBe(true)
  })

  // 场景：同一字段连续搜索时，只接受最后一次请求的响应。
  it('只接受同一字段最新一次搜索请求', () => {
    const lifecycle = new FormRequestLifecycle()
    // Given 同一字段已发起两次搜索
    lifecycle.beginDocument()
    const earlier = lifecycle.begin('supplier')
    const latest = lifecycle.begin('supplier')
    // When 两次请求按任意顺序返回
    // Then 只有最新请求仍可更新候选项
    expect(lifecycle.isCurrent(earlier)).toBe(false)
    expect(lifecycle.isCurrent(latest)).toBe(true)
  })

  // 场景：删除明细行时，只失效该行对应的请求键。
  it('按请求键前缀失效明细行请求而不影响其他表单请求', () => {
    const lifecycle = new FormRequestLifecycle()
    // Given 两行明细和一个顶层字段均有请求
    lifecycle.beginDocument()
    const removedRow = lifecycle.begin('items.row-a.supplier')
    const removedRowOtherField = lifecycle.begin('items.row-a.quantity')
    const keptRow = lifecycle.begin('items.row-b.supplier')
    const topLevel = lifecycle.begin('supplier')
    // When 仅删除 row-a
    lifecycle.invalidatePrefix('items.row-a.')
    // Then row-b 与顶层字段请求仍有效
    expect(lifecycle.isCurrent(removedRow)).toBe(false)
    expect(lifecycle.isCurrent(removedRowOtherField)).toBe(false)
    expect(lifecycle.isCurrent(keptRow)).toBe(true)
    expect(lifecycle.isCurrent(topLevel)).toBe(true)
  })
  // 场景：明细行重排后，行身份保持不变且不依赖数组索引。
  it('为明细行提供稳定且互不重复的运行时身份', () => {
    const getKey = createDetailRowKey()
    // Given 两个独立的明细行对象
    const first = { item: 'A' }
    const second = { item: 'B' }
    const firstKey = getKey(first)
    const secondKey = getKey(second)
    // When 明细行顺序发生变化
    const reordered = [second, first]
    // Then 每行仍保留原身份，且身份不会进入行数据
    expect(getKey(reordered[0])).toBe(secondKey)
    expect(getKey(reordered[1])).toBe(firstKey)
    expect(first).not.toHaveProperty('rowKey')
    expect(second).not.toHaveProperty('rowKey')
  })
})
