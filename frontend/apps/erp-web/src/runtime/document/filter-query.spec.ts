import { describe, expect, it } from 'vitest'
import { combineFilters, type FilterCondition, type FilterGroup } from './filter-query'

describe('combineFilters', () => {
  // 场景：快速筛选与高级筛选组合时，必须保留高级筛选树自身的 AND/OR 语义。
  it('将快速筛选作为外层 AND 条件，并保留高级筛选组的 OR 逻辑', () => {
    // Given 一个供应商快速筛选，以及两个 AND 条件组组成的高级 OR 筛选。
    const quickCondition: FilterCondition = {
      type: 'condition',
      field: 'supplier',
      operator: 'eq',
      value: 'supplier-1',
    }
    const advancedFilters: FilterGroup = {
      type: 'group',
      logic: 'or',
      children: [
        {
          type: 'group',
          logic: 'and',
          children: [
            { type: 'condition', field: 'status', operator: 'eq', value: 'Closed' },
            { type: 'condition', field: 'supplier', operator: 'eq', value: 'supplier-1' },
          ],
        },
        {
          type: 'group',
          logic: 'and',
          children: [
            { type: 'condition', field: 'order_date', operator: 'eq', value: '2026-12-02' },
            { type: 'condition', field: 'status', operator: 'eq', value: 'Draft' },
          ],
        },
      ],
    }

    // When 将快速筛选和高级筛选合并为服务端查询树。
    const combined = combineFilters([quickCondition], advancedFilters)

    // Then 外层保持 AND，快速筛选独立生效，高级筛选 OR 组作为嵌套节点保留。
    expect(combined).toEqual({
      type: 'group',
      logic: 'and',
      children: [quickCondition, advancedFilters],
    })
  })

  // 场景：没有高级筛选条件时，不应生成无意义的空嵌套组。
  it('没有高级筛选条件时只保留快速筛选', () => {
    // Given 一个快速筛选和空高级筛选组。
    const quickCondition: FilterCondition = {
      type: 'condition',
      field: 'supplier',
      operator: 'eq',
      value: 'supplier-1',
    }
    const advancedFilters: FilterGroup = { type: 'group', logic: 'and', children: [] }

    // When 合并筛选条件。
    const combined = combineFilters([quickCondition], advancedFilters)

    // Then 查询树仅包含快速筛选。
    expect(combined).toEqual({ type: 'group', logic: 'and', children: [quickCondition] })
  })
})
