import { normalizeDoctypeKey } from '../metadata'

export type ListMetadataResult = {
  metadata: Record<string, unknown>
}

/**
 * 合并同一 DocType 的并发 Metadata 请求。
 * 只缓存进行中的 Promise：失败后可重试，Metadata 更新后也不会被长期缓存遮蔽。
 */
export function createListMetadataLoader() {
  const pending = new Map<string, Promise<ListMetadataResult>>()

  function load(
    doctype: string,
    fetchMetadata: (doctype: string) => Promise<ListMetadataResult>,
  ): Promise<ListMetadataResult> {
    const key = normalizeDoctypeKey(doctype)
    const existing = pending.get(key)
    if (existing) return existing

    const request = fetchMetadata(doctype).finally(() => {
      if (pending.get(key) === request) pending.delete(key)
    })
    pending.set(key, request)
    return request
  }

  return { load }
}
