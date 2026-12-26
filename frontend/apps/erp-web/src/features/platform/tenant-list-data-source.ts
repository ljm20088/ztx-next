import type { DocumentRecord } from '../../runtime/document/document-client'
import type { ListDataSource } from '../../runtime/document/views/list-data-source'
import type { FilterCondition, FilterGroup, FilterNode } from '../../runtime/document/filter-query'

export type PlatformTenant = {
  id: string
  code: string
  name: string
  status: 'PENDING' | 'PROVISIONING' | 'ACTIVE' | 'INACTIVE' | 'FAILED'
  databaseName: string
  lastError: string | null
}

type TenantListResponse = { items: PlatformTenant[] }
type TenantFetcher = () => Promise<TenantListResponse>

const statusLabels: Record<PlatformTenant['status'], string> = {
  PENDING: '待开通',
  PROVISIONING: '开通中',
  ACTIVE: '已启用',
  INACTIVE: '已停用',
  FAILED: '开通失败',
}

/** 平台租户注册表的列表元数据；生命周期命令不通过普通表单保存。 */
export const tenantListMetadata: Record<string, unknown> = {
  doctype: 'Platform Tenant',
  label: '租户',
  fields: [
    { name: 'code', label: '租户编码', type: 'Text', required: true, minLength: 2, maxLength: 40, pattern: '^[a-z][a-z0-9_-]{1,39}
    { name: 'name', label: '租户名称', type: 'Text', required: true, minLength: 2, maxLength: 160, placeholder: '企业或客户名称' },
    { name: 'status', label: '状态', type: 'Text' },
    { name: 'database_name', label: '数据库', type: 'Text' },
    { name: 'last_error', label: '最近错误', type: 'Text' },
  ],
  views: {
    list: {
      fields: ['code', 'name', 'status', 'database_name', 'last_error'],
      filters: ['code', 'name', 'status'],
      sort: ['code', 'name', 'status'],
      search: { fields: ['code', 'name'], defaultField: 'code' },
      quickFilters: ['code', 'name'],
    },
    form: { sections: [{ label: '租户信息', fields: ['code', 'name'] }] },
  },
}

function toRecord(tenant: PlatformTenant): DocumentRecord {
  return {
    id: tenant.id,
    code: tenant.code,
    name: tenant.name,
    status: tenant.status,
    status_display: statusLabels[tenant.status],
    database_name: tenant.databaseName,
    last_error: tenant.lastError ?? '',
  }
}

function matchesCondition(record: DocumentRecord, condition: FilterCondition): boolean {
  const raw = record[condition.field]
  const actual = String(raw ?? '')
  const expected = condition.value
  switch (condition.operator) {
    case 'is_set': return raw !== undefined && raw !== null && actual !== ''
    case 'is_not_set': return raw === undefined || raw === null || actual === ''
    case 'contains': return actual.toLocaleLowerCase().includes(String(expected ?? '').toLocaleLowerCase())
    case 'not_contains': return !actual.toLocaleLowerCase().includes(String(expected ?? '').toLocaleLowerCase())
    case 'starts_with': return actual.toLocaleLowerCase().startsWith(String(expected ?? '').toLocaleLowerCase())
    case 'ends_with': return actual.toLocaleLowerCase().endsWith(String(expected ?? '').toLocaleLowerCase())
    case 'ne': return actual !== String(expected ?? '')
    case 'in': return Array.isArray(expected) && expected.map(String).includes(actual)
    case 'not_in': return Array.isArray(expected) && !expected.map(String).includes(actual)
    case 'eq':
    default: return actual === String(expected ?? '')
  }
}

function matchesNode(record: DocumentRecord, node: FilterNode): boolean {
  if (node.type === 'condition') return matchesCondition(record, node)
  const results = node.children.map(child => matchesNode(record, child))
  return node.logic === 'or' ? results.some(Boolean) : results.every(Boolean)
}

function compareValues(left: unknown, right: unknown): number {
  return new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    .compare(String(left ?? ''), String(right ?? ''))
}

/** 将平台控制面现有租户清单接口适配为通用列表查询结果。 */
export function createTenantListDataSource(fetchTenants: TenantFetcher): ListDataSource {
  return {
    async getMetadata() {
      return { valid: true, metadata: tenantListMetadata, version: 1 }
    },
    async list(_doctype, query) {
      const response = await fetchTenants()
      let items = (response.items ?? []).map(toRecord)
      if (query.filters?.children.length) {
        items = items.filter(record => matchesNode(record, query.filters as FilterGroup))
      }
      if (query.sortField) {
        const sortField = query.sortField
        const direction = query.sortDirection === 'desc' ? -1 : 1
        items = [...items].sort((left, right) => direction * compareValues(left[sortField], right[sortField]))
      }
      const total = items.length
      const page = Math.max(1, query.page)
      const pageSize = Math.max(0, query.pageSize)
      const pageItems = pageSize === 0
        ? items
        : items.slice((page - 1) * pageSize, page * pageSize)
      return { items: pageItems, total, page, pageSize }
    },
    async searchReferences() {
      return { items: [] }
    },
  }
}
, placeholder: '例如：acme' },
    { name: 'name', label: '租户名称', type: 'Text', required: true },
    { name: 'status', label: '状态', type: 'Text' },
    { name: 'database_name', label: '数据库', type: 'Text' },
    { name: 'last_error', label: '最近错误', type: 'Text' },
  ],
  views: {
    list: {
      fields: ['code', 'name', 'status', 'database_name', 'last_error'],
      filters: ['code', 'name', 'status'],
      sort: ['code', 'name', 'status'],
      search: { fields: ['code', 'name'], defaultField: 'code' },
      quickFilters: ['code', 'name'],
    },
    form: { fields: [], sections: [] },
  },
}

function toRecord(tenant: PlatformTenant): DocumentRecord {
  return {
    id: tenant.id,
    code: tenant.code,
    name: tenant.name,
    status: tenant.status,
    status_display: statusLabels[tenant.status],
    database_name: tenant.databaseName,
    last_error: tenant.lastError ?? '',
  }
}

function matchesCondition(record: DocumentRecord, condition: FilterCondition): boolean {
  const raw = record[condition.field]
  const actual = String(raw ?? '')
  const expected = condition.value
  switch (condition.operator) {
    case 'is_set': return raw !== undefined && raw !== null && actual !== ''
    case 'is_not_set': return raw === undefined || raw === null || actual === ''
    case 'contains': return actual.toLocaleLowerCase().includes(String(expected ?? '').toLocaleLowerCase())
    case 'not_contains': return !actual.toLocaleLowerCase().includes(String(expected ?? '').toLocaleLowerCase())
    case 'starts_with': return actual.toLocaleLowerCase().startsWith(String(expected ?? '').toLocaleLowerCase())
    case 'ends_with': return actual.toLocaleLowerCase().endsWith(String(expected ?? '').toLocaleLowerCase())
    case 'ne': return actual !== String(expected ?? '')
    case 'in': return Array.isArray(expected) && expected.map(String).includes(actual)
    case 'not_in': return Array.isArray(expected) && !expected.map(String).includes(actual)
    case 'eq':
    default: return actual === String(expected ?? '')
  }
}

function matchesNode(record: DocumentRecord, node: FilterNode): boolean {
  if (node.type === 'condition') return matchesCondition(record, node)
  const results = node.children.map(child => matchesNode(record, child))
  return node.logic === 'or' ? results.some(Boolean) : results.every(Boolean)
}

function compareValues(left: unknown, right: unknown): number {
  return new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    .compare(String(left ?? ''), String(right ?? ''))
}

/** 将平台控制面现有租户清单接口适配为通用列表查询结果。 */
export function createTenantListDataSource(fetchTenants: TenantFetcher): ListDataSource {
  return {
    async getMetadata() {
      return { valid: true, metadata: tenantListMetadata, version: 1 }
    },
    async list(_doctype, query) {
      const response = await fetchTenants()
      let items = (response.items ?? []).map(toRecord)
      if (query.filters?.children.length) {
        items = items.filter(record => matchesNode(record, query.filters as FilterGroup))
      }
      if (query.sortField) {
        const sortField = query.sortField
        const direction = query.sortDirection === 'desc' ? -1 : 1
        items = [...items].sort((left, right) => direction * compareValues(left[sortField], right[sortField]))
      }
      const total = items.length
      const page = Math.max(1, query.page)
      const pageSize = Math.max(0, query.pageSize)
      const pageItems = pageSize === 0
        ? items
        : items.slice((page - 1) * pageSize, page * pageSize)
      return { items: pageItems, total, page, pageSize }
    },
    async searchReferences() {
      return { items: [] }
    },
  }
}
