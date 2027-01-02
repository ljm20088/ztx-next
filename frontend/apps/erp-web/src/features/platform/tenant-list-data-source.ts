import platformTenantMetadata from '../../../../../../apps/platform/tenant/tenant.json'
import { platformDocumentClient, type DocumentDataSource, type DocumentNumberRule, type DocumentRecord, type OneTimeCredential } from '../../runtime/document/document-client'
import type { ListActionResult, ListDataSource } from '../../runtime/document/views/list-data-source'
import type { FilterCondition, FilterGroup, FilterNode } from '../../runtime/document/filter-query'

export type PlatformTenant = {
  id: string
  code: string
  name: string
  status: 'PENDING' | 'PROVISIONING' | 'ACTIVE' | 'INACTIVE' | 'FAILED'
  databaseName: string
  lastError: string | null
  version: number
}

type TenantListResponse = { items: PlatformTenant[] }
type TenantFetcher = () => Promise<TenantListResponse>

/** 平台作用域 DocType 元数据由 apps/platform/tenant/tenant.json 提供。 */
export const tenantListMetadata: Record<string, unknown> = platformTenantMetadata

function toRecord(tenant: PlatformTenant): DocumentRecord {
  return {
    id: tenant.id,
    tenant_code: tenant.code,
    tenant_name: tenant.name,
    status: tenant.status,
    database_name: tenant.databaseName,
    last_error: tenant.lastError ?? '',
    version: tenant.version,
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
    dictionaries: platformDocumentClient,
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
    searchReferences: (...args) => platformDocumentClient.searchReferences(...args),
    getReference: (target, id) => platformDocumentClient.getReference(target, id),
  }
}

type TenantApiRequest = (path: string, method?: string, payload?: unknown) => Promise<unknown>
type TenantProvisioningResponse = { tenant: PlatformTenant; setupToken?: string }

function setupCredential(token?: string): OneTimeCredential | undefined {
  return token
    ? { label: '租户管理员一次性初始化凭据（24 小时有效）；请打开 /tenant/login?setup=1 完成设置', value: token }
    : undefined
}

/** 平台租户的控制面适配器：UI 使用通用表单/列表，租户生命周期仍通过受保护平台 API 执行。 */
export function createPlatformTenantDataSource(request: TenantApiRequest): ListDataSource & DocumentDataSource {
  const documentPath = '/api/v1/platform/documents/Platform%20Tenant'
  const fetchTenants = async (): Promise<TenantListResponse> => {
    const response = await request(documentPath + '?page=1&pageSize=0') as {
      items: Record<string, unknown>[]
    }
    return {
      items: response.items.map(item => ({
        id: String(item.id ?? ''),
        code: String(item.tenant_code ?? ''),
        name: String(item.tenant_name ?? ''),
        status: String(item.status ?? 'PENDING') as PlatformTenant['status'],
        databaseName: String(item.database_name ?? ''),
        lastError: item.last_error == null ? null : String(item.last_error),
        version: Number(item.version ?? 0),
      })),
    }
  }
  const listSource = createTenantListDataSource(fetchTenants)

  return {
    ...listSource,
    async getMetadata() {
      return { valid: true, metadata: tenantListMetadata, version: 1 }
    },
    async get(_doctype, id) {
      const response = await request(documentPath + '/' + encodeURIComponent(id)) as Record<string, unknown>
      return toRecord({
        id: String(response.id ?? ''),
        code: String(response.tenant_code ?? ''),
        name: String(response.tenant_name ?? ''),
        status: String(response.status ?? 'PENDING') as PlatformTenant['status'],
        databaseName: String(response.database_name ?? ''),
        lastError: response.last_error == null ? null : String(response.last_error),
        version: Number(response.version ?? 0),
      })
    },
    async create(_doctype, document) {
      const response = await request(
        documentPath + '/actions/create',
        'POST',
        { code: String(document.tenant_code ?? ''), name: String(document.tenant_name ?? '') },
      ).then(result => result as TenantProvisioningResponse)
      return {
        kind: 'created',
        record: toRecord(response.tenant),
        oneTimeCredential: setupCredential(response.setupToken),
      }
    },
    async update(_doctype, id, document) {
      if (!id) throw new Error('租户 ID 缺失')
      return request(
        documentPath + '/actions/update',
        'POST',
        { id, code: String(document.tenant_code ?? ''), name: String(document.tenant_name ?? ''), version: Number(document.version) },
      ).then(response => toRecord(response as PlatformTenant))
    },
    async delete() {
      throw new Error('平台租户不能通过普通删除操作移除')
    },
    async getNumberRule(): Promise<DocumentNumberRule | null> {
      return null
    },
    async getReference() {
      throw new Error('平台租户数据源不提供关联档案')
    },
    async fetchReferenceValues() {
      return { values: {} }
    },
    async runAction(_doctype, action, record): Promise<ListActionResult> {
      const id = String(record.id ?? '')
      if (!id) throw new Error('租户 ID 缺失')
      if (action === 'enable' || action === 'disable') {
        await request(
          documentPath + '/actions/' + action,
          'POST',
          { id },
        )
        return { message: action === 'enable' ? '租户已启用' : '租户已停用' }
      }
      if (action === 'retry') {
        const response = await request(
          documentPath + '/actions/retry',
          'POST',
          { id },
        ).then(result => result as TenantProvisioningResponse)
        return {
          message: response.tenant.status === 'ACTIVE' ? '租户开通成功' : '租户开通任务已提交',
          oneTimeCredential: setupCredential(response.setupToken),
        }
      }
      throw new Error('不支持的租户操作：' + action)
    },
  }
}
