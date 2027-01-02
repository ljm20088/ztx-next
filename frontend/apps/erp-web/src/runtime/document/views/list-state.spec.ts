import { describe, expect, it } from 'vitest'
import { createListStateSnapshot, normalizeListPageSize, normalizeListState } from './list-state'

describe('list-state', () => {
  it('将分页大小规范化到列表支持的范围', () => {
    // Given 分页大小来自旧版或损坏的持久化状态
    // When 规范化分页大小
    // Then 仅保留 0 到 100 的整数，其余回退到默认值
    expect(normalizeListPageSize(0)).toBe(0)
    expect(normalizeListPageSize(100)).toBe(100)
    expect(normalizeListPageSize(101)).toBe(20)
    expect(normalizeListPageSize(-1)).toBe(20)
    expect(normalizeListPageSize(20.5)).toBe(20)
    expect(normalizeListPageSize(undefined)).toBe(20)
  })

  it('规范化并隔离从存储恢复的列表查询状态', () => {
    // Given 存储中混有无效字段、旧版本分页状态和可变筛选条件
    const stored = {
      quickFilterValues: { supplier: 'SUP-001', invalid: 4 },
      quickLinkLabels: { supplier: '供应商 A' },
      filters: { type: 'group', logic: 'and', children: [] },
      appliedFilters: null,
      sortField: 12,
      sortDirection: 'sideways',
      page: -3,
      pageSize: 500,
    }
    // When 恢复列表状态
    const restored = normalizeListState(stored)
    // Then 只接受合法字段并回退到安全默认值
    expect(restored).toEqual({
      quickFilterValues: { supplier: 'SUP-001' },
      quickLinkLabels: { supplier: '供应商 A' },
      filters: { type: 'group', logic: 'and', children: [] },
      appliedFilters: { type: 'group', logic: 'and', children: [] },
      sortField: '',
      sortDirection: 'desc',
      page: 1,
      pageSize: 20,
    })
    // Then 修改恢复后的筛选条件不会污染原始存储对象
    ;(restored!.filters as { children: unknown[] }).children.push('changed')
    expect((stored.filters as { children: unknown[] }).children).toEqual([])
  })

  it('为列表查询状态创建独立快照', () => {
    // Given 当前列表查询条件包含嵌套筛选组
    const current = {
      quickFilterValues: { supplier: 'SUP-001' },
      quickLinkLabels: { supplier: '供应商 A' },
      filters: { type: 'group', logic: 'and', children: [{ type: 'condition', field: 'status', operator: 'eq', value: 'open' }] },
      appliedFilters: { type: 'group', logic: 'and', children: [] },
      sortField: 'code',
      sortDirection: 'asc' as const,
      page: 2,
      pageSize: 20,
    }
    // When 保存工作区快照
    const snapshot = createListStateSnapshot(current)
    // Then 后续修改当前状态不改变已保存快照
    current.quickFilterValues.supplier = 'SUP-002'
    ;(current.filters.children[0] as { value: string }).value = 'closed'
    expect(snapshot.quickFilterValues.supplier).toBe('SUP-001')
    expect((snapshot.filters as { children: { value: string }[] }).children[0]!.value).toBe('open')
  })

  it('兼容缺少分页大小的历史列表状态', () => {
    // Given 旧版本只保存了页码而没有 pageSize
    const legacy = { page: 3, sortDirection: 'asc' }
    // When 规范化旧状态
    const restored = normalizeListState(legacy)
    // Then 使用默认筛选条件与分页大小，同时保留有效页码
    expect(restored?.page).toBe(3)
    expect(restored?.pageSize).toBe(20)
    expect(restored?.filters).toEqual({ type: 'group', logic: 'and', children: [] })
  })
})
