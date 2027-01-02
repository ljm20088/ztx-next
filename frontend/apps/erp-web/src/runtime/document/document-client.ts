import { requestJson, requestJsonWithAuthRedirect } from '../../shared/api'
import type { FilterGroup } from './filter-query'

export type DocumentRecord = Record<string, unknown> & { id?: string; version?: number }
export type OneTimeCredential = { label: string; value: string }
export type DocumentCreateResult = {
  kind: 'created'
  record: DocumentRecord
  oneTimeCredential?: OneTimeCredential
}
export type DocumentNumberRule = {
  doctype: string
  numberField: string
  mode: 'AUTO' | 'MANUAL'
  pattern: string | null
  resetPeriod: 'NEVER' | 'YEARLY'
  allowEditAfterCreate: boolean
}
export type LinkOption = { id: string; label: string; description?: string }
export type LinkSearchContext = {
  sourceDoctype: string
  sourceField: string
  sourceValues: Record<string, unknown>
}
export type LinkFetchContext = {
  sourceDoctype: string
  sourceField: string
  sourceValues: Record<string, unknown>
}
type DocumentListQuery = {
  page: number
  pageSize: number
  search?: string
  searchFields?: string[]
  filterField?: string
  filterValue?: string
  sortField?: string
  sortDirection?: 'asc' | 'desc'
  filters?: FilterGroup
}
type DocumentListResult = {
  items: DocumentRecord[]
  total: number
  page: number
  pageSize: number
}
type MetadataResult = { valid: boolean; metadata: Record<string, unknown>; version: number }
type JsonRequester = <T = unknown>(input: RequestInfo | URL, init?: RequestInit) => Promise<T>

function queryString(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && String(value) !== '') params.set(key, String(value))
  }
  return params.toString()
}

/** UI Runtime 的单据 API 门面；不同受信作用域使用独立 API 前缀与认证处理。 */
export class DocumentClient {
  constructor(
    readonly apiPrefix = '/api/v1',
    readonly scopeKey = 'tenant',
    private readonly request: JsonRequester = requestJson,
  ) {}

  private endpoint(path: string) {
    return this.apiPrefix + path
  }

  getMetadata(doctype: string): Promise<MetadataResult> {
    return this.request(this.endpoint('/metadata/' + encodeURIComponent(doctype)))
  }

  list(doctype: string, query: DocumentListQuery): Promise<DocumentListResult> {
    const params = queryString({
      ...query,
      searchFields: query.searchFields?.join(','),
      filters: query.filters ? JSON.stringify(query.filters) : undefined,
    })
    return this.request(this.endpoint('/documents/' + encodeURIComponent(doctype) + '?' + params))
  }

  get(doctype: string, id: string): Promise<DocumentRecord> {
    return this.request(this.endpoint('/documents/' + encodeURIComponent(doctype) + '/' + encodeURIComponent(id)))
  }

  create(doctype: string, document: Record<string, unknown>): Promise<DocumentRecord> {
    return this.request(this.endpoint('/documents/' + encodeURIComponent(doctype)), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(document),
    })
  }

  update(doctype: string, id: string, document: Record<string, unknown>): Promise<DocumentRecord> {
    return this.request(this.endpoint('/documents/' + encodeURIComponent(doctype) + '/' + encodeURIComponent(id)), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(document),
    })
  }

  delete(doctype: string, id: string, version: number): Promise<void> {
    return this.request(this.endpoint('/documents/' + encodeURIComponent(doctype) + '/' + encodeURIComponent(id)), {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version }),
    })
  }

  searchReferences(target: string, query: string, limit = 20, context?: LinkSearchContext): Promise<{ items: LinkOption[] }> {
    const params = queryString({
      q: query,
      limit,
      sourceDoctype: context?.sourceDoctype,
      sourceField: context?.sourceField,
      sourceValues: context ? JSON.stringify(context.sourceValues) : undefined,
    })
    return this.request(this.endpoint('/references/' + encodeURIComponent(target) + '?' + params))
  }

  getReference(target: string, id: string): Promise<LinkOption> {
    const params = queryString({ id })
    return this.request(this.endpoint('/references/' + encodeURIComponent(target) + '?' + params))
  }

  getNumberRule(doctype: string): Promise<DocumentNumberRule | null> {
    return this.request<{ items: Array<{ doctype: string; rule: DocumentNumberRule | null }> }>(
      this.endpoint('/number-rules'),
      { cache: 'no-store' },
    ).then(result => result.items.find(item => item.doctype === doctype)?.rule ?? null)
  }

  get dictionaries(): DictionaryDataSource {
    return this
  }

  fetchReferenceValues(
    target: string,
    id: string,
    context: LinkFetchContext,
  ): Promise<{ values: Record<string, unknown> }> {
    const params = queryString({
      sourceDoctype: context.sourceDoctype,
      sourceField: context.sourceField,
      sourceValues: JSON.stringify(context.sourceValues),
    })
    return this.request(
      this.endpoint('/references/' + encodeURIComponent(target) + '/' + encodeURIComponent(id) + '/fetch?' + params),
    )
  }
}

export const documentClient = new DocumentClient()

const platformRequest: JsonRequester = <T>(input: RequestInfo | URL, init?: RequestInit) =>
  requestJsonWithAuthRedirect<T>(input, init, () => {
    if (typeof window !== 'undefined' && window.location.pathname !== '/platform/login') {
      window.location.replace('/platform/login')
    }
  })

/** 平台控制面客户端；只访问平台 Runtime API，不携带或推导租户身份。 */
export const platformDocumentClient = new DocumentClient('/api/v1/platform', 'platform', platformRequest)

export type DictionaryDataSource = Pick<DocumentClient, 'list' | 'get' | 'scopeKey'>

/** 表单 Runtime 接入受控数据域时，必须同时提供同作用域的字典访问能力。 */
export type DocumentDataSource = Pick<
  DocumentClient,
  'getMetadata' | 'get' | 'update' | 'delete' | 'searchReferences' |
  'getReference' | 'fetchReferenceValues' | 'getNumberRule'
> & {
  create(doctype: string, document: Record<string, unknown>): Promise<DocumentRecord | DocumentCreateResult>
  dictionaries: DictionaryDataSource
}
