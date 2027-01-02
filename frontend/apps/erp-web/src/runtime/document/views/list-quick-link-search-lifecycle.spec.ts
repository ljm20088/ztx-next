import { describe, expect, it } from 'vitest'
import { createListQuickLinkSearchLifecycle } from './list-quick-link-search-lifecycle'

describe('list-quick-link-search-lifecycle', () => {
  it('同一字段只允许最新搜索提交候选项', () => {
    // Given 同一关联字段已有一个未完成搜索
    const lifecycle = createListQuickLinkSearchLifecycle()
    const first = lifecycle.begin('supplier')
    // When 用户继续输入并启动新搜索
    const second = lifecycle.begin('supplier')
    // Then 旧搜索失效且新搜索有效
    expect(lifecycle.isCurrent('supplier', first)).toBe(false)
    expect(lifecycle.isCurrent('supplier', second)).toBe(true)
  })

  it('失效指定字段时不影响其他字段的搜索', () => {
    // Given 两个关联字段分别存在未完成搜索
    const lifecycle = createListQuickLinkSearchLifecycle()
    const supplier = lifecycle.begin('supplier')
    const buyer = lifecycle.begin('buyer')
    // When 仅使供应商字段的搜索失效
    lifecycle.invalidate('supplier')
    // Then 供应商旧请求失效而采购员请求仍有效
    expect(lifecycle.isCurrent('supplier', supplier)).toBe(false)
    expect(lifecycle.isCurrent('buyer', buyer)).toBe(true)
  })

  it('列表离开活动状态时使所有字段的搜索失效', () => {
    // Given 多个关联字段均有未完成搜索
    const lifecycle = createListQuickLinkSearchLifecycle()
    const supplier = lifecycle.begin('supplier')
    const buyer = lifecycle.begin('buyer')
    // When 列表被停用或卸载
    lifecycle.invalidateAll()
    // Then 所有旧搜索均不能再提交结果
    expect(lifecycle.isCurrent('supplier', supplier)).toBe(false)
    expect(lifecycle.isCurrent('buyer', buyer)).toBe(false)
  })
})
