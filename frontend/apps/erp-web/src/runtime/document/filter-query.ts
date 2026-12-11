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
