import type { RuntimeField } from './metadata'
import type { FilterGroup } from './filter-query'

/** 将 Link Metadata 条件解析为列表 API 可执行的过滤树；动态依赖缺失时拒绝无约束查询。 */
export function buildLinkAdvancedSearchFilters(
  field: Pick<RuntimeField, 'filters'>,
  sourceRecord: Record<string, unknown>,
): FilterGroup | undefined {
  const conditions = Object.entries(field.filters ?? {}).map(([name, configured]) => {
    const dependency = typeof configured === 'object' && configured !== null ? configured.field : undefined
    const value = dependency ? sourceRecord[dependency] : configured
    if (value === undefined || value === null || String(value).trim() === '') {
      throw new Error(dependency
        ? '请先填写筛选依赖字段“' + dependency + '”，再进行高级搜索。'
        : '关联筛选条件不完整，暂时无法搜索。')
    }
    return { type: 'condition' as const, field: name, operator: 'eq', value: String(value) }
  })
  return conditions.length ? { type: 'group', logic: 'and', children: conditions } : undefined
}
