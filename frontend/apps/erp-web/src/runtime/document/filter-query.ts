export type FilterCondition = {
  type: 'condition'
  field: string
  operator: string
  value?: string | number | string[]
}
export type FilterGroup = {
  type: 'group'
  logic: 'and' | 'or'
  children: Array<FilterCondition | FilterGroup>
}
export type FilterNode = FilterCondition | FilterGroup

/** 判断筛选树是否可以提交；空组不改变语义，未填写的条件不能静默变成无条件查询。 */
export function isFilterComplete(node: FilterNode): boolean {
  if (node.type === 'group') return node.children.every(isFilterComplete)
  if (!node.field) return false
  if (node.operator === 'is_set' || node.operator === 'is_not_set') return true
  if (node.operator === 'in') return Array.isArray(node.value) && node.value.length > 0
  return node.value !== undefined && node.value !== null && String(node.value).trim().length > 0
}

/** 将快速筛选与高级筛选组合；高级筛选必须作为子组保留自身 AND/OR 逻辑。 */
export function combineFilters(
  quickConditions: FilterCondition[],
  appliedFilters: FilterGroup,
): FilterGroup {
  return {
    type: 'group',
    logic: 'and',
    children: [
      ...quickConditions,
      ...(appliedFilters.children.length ? [appliedFilters] : []),
    ],
  }
}
