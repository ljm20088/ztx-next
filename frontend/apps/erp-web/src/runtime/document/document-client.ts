import { requestJson } from '../../shared/api'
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

function queryString(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && String(value) !== '') params.set(key, String(value))
  }
  return params.toString()
}

/** UI Runtime 的单据 API 门面；页面只描述业务意图，不拼接 HTTP 请求细节。 */
export class DocumentClient {
  getMetadata(doctype: string): Promise<MetadataResult> {
    return requestJson('/api/v1/metadata/' + encodeURIComponent(doctype))
  }

  list(doctype: string, query: DocumentListQuery): Promise<DocumentListResult> {
    const params = queryString({
      ...query,
      searchFields: query.searchFields?.join(','),
      filters: query.filters ? JSON.stringify(query.filters) : undefined,
    })
    return requestJson('/api/v1/documents/' + encodeURIComponent(doctype) + '?' + params)
  }

  get(doctype: string, id: string): Promise<DocumentRecord> {
    return requestJson('/api/v1/documents/' + encodeURIComponent(doctype) + '/' + encodeURIComponent(id))
  }

  create(doctype: string, document: Record<string, unknown>): Promise<DocumentRecord> {
    return requestJson('/api/v1/documents/' + encodeURIComponent(doctype), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(document),
    })
  }

  update(doctype: string, id: string, document: Record<string, unknown>): Promise<DocumentRecord> {
    return requestJson('/api/v1/documents/' + encodeURIComponent(doctype) + '/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(document),
    })
  }

  delete(doctype: string, id: string, version: number): Promise<void> {
    return requestJson('/api/v1/documents/' + encodeURIComponent(doctype) + '/' + encodeURIComponent(id), {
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
    return requestJson('/api/v1/references/' + encodeURIComponent(target) + '?' + params)
  }

  getReference(target: string, id: string): Promise<LinkOption> {
    const params = queryString({ id })
    return requestJson('/api/v1/references/' + encodeURIComponent(target) + '?' + params)
  }

  getNumberRule(doctype: string): Promise<DocumentNumberRule | null> {
    return requestJson<{ items: Array<{ doctype: string; rule: DocumentNumberRule | null }> }>(
      '/api/v1/number-rules',
      { cache: 'no-store' },
    ).then(result => result.items.find(item => item.doctype === doctype)?.rule ?? null)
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
    return requestJson(
      '/api/v1/references/' + encodeURIComponent(target) + '/' + encodeURIComponent(id) + '/fetch?' + params,
    )
  }
}

export const documentClient = new DocumentClient()

/** 表单 Runtime 可接入不同受控数据域；普通租户单据仍使用 DocumentClient。 */
export type DocumentDataSource = Pick<
  DocumentClient,
  'getMetadata' | 'get' | 'update' | 'delete' | 'searchReferences' |
  'getReference' | 'fetchReferenceValues' | 'getNumberRule'
> & {
  create(doctype: string, document: Record<string, unknown>): Promise<DocumentRecord | DocumentCreateResult>
}
