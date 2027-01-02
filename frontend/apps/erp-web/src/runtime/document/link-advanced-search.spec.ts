import { describe, expect, it } from 'vitest'
import { buildLinkAdvancedSearchFilters } from './link-advanced-search'

describe('buildLinkAdvancedSearchFilters', () => {
  // 场景：Link 同时声明静态和动态条件时，两类条件都必须进入服务端过滤树。
  it('解析静态条件和当前记录中的动态条件', () => {
    // Given 一个包含静态状态和动态供应商依赖的 Link Metadata。
    const field = { filters: { status: 'Active', supplier: { field: 'supplier_id' } } }

    // When 使用当前表单记录解析过滤条件。
    const result = buildLinkAdvancedSearchFilters(field, { supplier_id: 'supplier-uuid' })

    // Then 两项条件以 AND 关系提交给通用列表 API。
    expect(result).toEqual({
      type: 'group',
      logic: 'and',
      children: [
        { type: 'condition', field: 'status', operator: 'eq', value: 'Active' },
        { type: 'condition', field: 'supplier', operator: 'eq', value: 'supplier-uuid' },
      ],
    })
  })

  // 场景：动态过滤依赖尚未填写时，不能退化成无条件查询。
  it('动态依赖为空时拒绝查询', () => {
    // Given 一个依赖当前供应商字段的 Link 过滤条件，但供应商尚未选择。
    const field = { filters: { supplier: { field: 'supplier_id' } } }

    // When 解析过滤条件。
    // Then 明确提示先填写依赖字段，而不是返回无过滤条件。
    expect(() => buildLinkAdvancedSearchFilters(field, { supplier_id: '' }))
      .toThrow('请先填写筛选依赖字段“supplier_id”')
  })

  // 场景：没有配置 Link Filters 时，高级搜索不附加多余过滤条件。
  it('没有过滤配置时返回 undefined', () => {
    // Given 一个未配置 filters 的 Link 字段。
    const field = {}

    // When 解析过滤条件。
    const result = buildLinkAdvancedSearchFilters(field, {})

    // Then 由列表 API 执行普通权限范围内的查询。
    expect(result).toBeUndefined()
  })
})
