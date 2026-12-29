import type { FilterGroup } from '../filter-query'

/** 列表查询状态在列表视图与工作区之间共享；不包含列表数据或 UI 状态。 */
export interface WorkspaceListState {
  quickFilterValues: Record<string, string>
  quickLinkLabels: Record<string, string>
  filters: unknown
  appliedFilters: unknown
  sortField: string
  sortDirection: 'asc' | 'desc'
  page: number
  /** 旧版本的 sessionStorage 记录可能没有 pageSize，读取时回退为默认值。 */
  pageSize?: number
}

const emptyFilterGroup = (): FilterGroup => ({ type: 'group', logic: 'and', children: [] })

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

/** 对来自 sessionStorage / 工作区的状态做边界校验，避免旧版本或损坏数据污染列表运行时。 */
export function normalizeListState(value: unknown): WorkspaceListState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const state = value as Record<string, unknown>
  const page = Number.isInteger(state.page) && Number(state.page) > 0 ? Number(state.page) : 1
  const pageSize = Number.isInteger(state.pageSize) && Number(state.pageSize) >= 0 && Number(state.pageSize) <= 100 ? Number(state.pageSize) : 20
  return {
    quickFilterValues: stringRecord(state.quickFilterValues),
    quickLinkLabels: stringRecord(state.quickLinkLabels),
    filters: state.filters && typeof state.filters === 'object' ? cloneListValue(state.filters) : emptyFilterGroup(),
    appliedFilters: state.appliedFilters && typeof state.appliedFilters === 'object' ? cloneListValue(state.appliedFilters) : emptyFilterGroup(),
    sortField: typeof state.sortField === 'string' ? state.sortField : '',
    sortDirection: state.sortDirection === 'asc' ? 'asc' : 'desc',
    page,
    pageSize,
  }
}

/** 列表查询条件仅包含可序列化数据；复制失败时回退为独立的默认值。 */
export function cloneListValue<T>(value: T, fallback?: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return fallback === undefined ? value : JSON.parse(JSON.stringify(fallback)) as T
  }
}

export function createListStateSnapshot(state: WorkspaceListState): WorkspaceListState {
  return {
    quickFilterValues: { ...state.quickFilterValues },
    quickLinkLabels: { ...state.quickLinkLabels },
    filters: cloneListValue(state.filters),
    appliedFilters: cloneListValue(state.appliedFilters),
    sortField: state.sortField,
    sortDirection: state.sortDirection,
    page: state.page,
    pageSize: state.pageSize,
  }
}

/** 将持久化分页大小规范化为列表支持的范围；0 表示显示全部。 */
export function normalizeListPageSize(value: unknown): number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 100 ? Number(value) : 20
}
