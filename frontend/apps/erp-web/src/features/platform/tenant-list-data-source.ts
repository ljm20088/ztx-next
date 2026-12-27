import type { DocumentDataSource, DocumentNumberRule, DocumentRecord, OneTimeCredential } from '../../runtime/document/document-client'
import type { ListActionResult, ListDataSource } from '../../runtime/document/views/list-data-source'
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

/** 平台租户注册表的列表与创建字段元数据；生命周期命令不通过普通表单保存。 */
export const tenantListMetadata: Record<string, unknown> = {
  doctype: 'Platform Tenant',
  label: '租户',
  identifierField: 'code',
  fields: [
    {
      name: 'code',
      label: '租户编码',
      type: 'Text',
      required: true,
      minLength: 2,
      maxLength: 40,
      pattern: '^[a-z][a-z0-9_-]{1,39}$',
      placeholder: '例如：acme',
    },
    {
      name: 'name',
      label: '租户名称',
      type: 'Text',
      required: true,
      minLength: 2,
      maxLength: 160,
      placeholder: '企业或客户名称',
    },
    { name: 'status', label: '状态', type: 'Select', options: ['NEW', 'PENDING', 'PROVISIONING', 'ACTIVE', 'INACTIVE', 'FAILED'], defaultValue: 'NEW' },
    { name: 'database_name', label: '数据库', type: 'Text', readOnly: true },
    { name: 'last_error', label: '最近错误', type: 'Text', readOnly: true },
  ],
  views: {
    list: {
      fields: ['code', 'name', 'status', 'database_name', 'last_error'],
      filters: ['code', 'name', 'status'],
      sort: ['code', 'name', 'status'],
      search: { fields: ['code', 'name'], defaultField: 'code' },
      quickFilters: ['code', 'name'],
      actions: [
        {
          name: 'disable',
          label: '停用',
          visibleWhen: { field: 'status', equals: 'ACTIVE' },
          confirmation: {
            title: '停用租户',
            description: '停用后，该租户的后续请求将无法继续使用。是否停用？',
            confirmLabel: '停用',
            tone: 'danger',
          },
        },
        { name: 'enable', label: '启用', visibleWhen: { field: 'status', equals: 'INACTIVE' } },
        {
          name: 'retry',
          label: '重试开通',
          visibleWhen: { field: 'status', values: ['FAILED', 'PROVISIONING'] },
          confirmation: {
            title: '重试租户开通',
            description: '系统将重新执行租户数据库准备流程，并签发新的管理员初始化凭据。',
            confirmLabel: '重试开通',
          },
        },
      ],
    },
    form: {
      sections: [{ label: '租户信息', fields: ['code', 'name'], moreFields: ['status', 'database_name', 'last_error'] }],
      statusField: 'status',
      editableValues: ['NEW'],
    },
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

type TenantApiRequest = (path: string, method?: string, payload?: unknown) => Promise<unknown>
type TenantProvisioningResponse = { tenant: PlatformTenant; setupToken?: string }

function setupCredential(token?: string): OneTimeCredential | undefined {
  return token
    ? { label: '租户管理员一次性初始化凭据（24 小时有效）', value: token }
    : undefined
}

/** 平台租户的控制面适配器：UI 使用通用表单/列表，租户生命周期仍通过受保护平台 API 执行。 */
export function createPlatformTenantDataSource(request: TenantApiRequest): ListDataSource & DocumentDataSource {
  const listSource = createTenantListDataSource(
    () => request('/api/v1/platform/tenants').then(response => response as TenantListResponse),
  )

  return {
    ...listSource,
    async getMetadata() {
      return { valid: true, metadata: tenantListMetadata, version: 1 }
    },
    async get(_doctype, id) {
      const response = await request('/api/v1/platform/tenants').then(result => result as TenantListResponse)
      const tenant = response.items.find(item => item.id === id)
      if (!tenant) throw new Error('租户不存在或已被移除')
      return toRecord(tenant)
    },
    async create(_doctype, document) {
      const response = await request(
        '/api/v1/platform/tenants',
        'POST',
        { code: String(document.code ?? ''), name: String(document.name ?? '') },
      ).then(result => result as TenantProvisioningResponse)
      return {
        kind: 'created',
        record: toRecord(response.tenant),
        oneTimeCredential: setupCredential(response.setupToken),
      }
    },
    async update() {
      throw new Error('平台租户资料暂不支持普通表单编辑')
    },
    async delete() {
      throw new Error('平台租户不能通过普通删除操作移除')
    },
    async getNumberRule(_doctype: string): Promise<DocumentNumberRule | null> {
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
          '/api/v1/platform/tenants/' + encodeURIComponent(id) + '/' + action,
          'POST',
        )
        return { message: action === 'enable' ? '租户已启用' : '租户已停用' }
      }
      if (action === 'retry') {
        const response = await request(
          '/api/v1/platform/tenants/' + encodeURIComponent(id) + '/retry',
          'POST',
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
