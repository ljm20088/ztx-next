import { normalizeDoctypeKey } from '../metadata'

export type ListMetadataResult = {
  metadata: Record<string, unknown>
}

/**
 * 按 DataSource 与 DocType 合并并发 Metadata 请求。
 * 只缓存进行中的 Promise：失败后可重试，不同数据源之间不共享请求，也不长期遮蔽 Metadata 更新。
 */
export function createListMetadataLoader() {
  const pendingBySource = new WeakMap<object, Map<string, Promise<ListMetadataResult>>>()

  function load(
    doctype: string,
    source: object,
    fetchMetadata: (doctype: string) => Promise<ListMetadataResult>,
  ): Promise<ListMetadataResult> {
    const key = normalizeDoctypeKey(doctype)
    let pending = pendingBySource.get(source)
    if (!pending) {
      pending = new Map()
      pendingBySource.set(source, pending)
    }
    const existing = pending.get(key)
    if (existing) return existing

    const request = fetchMetadata(doctype).finally(() => {
      if (pending?.get(key) === request) pending.delete(key)
    })
    pending.set(key, request)
    return request
  }

  return { load }
}
