import { describe, expect, it, vi } from 'vitest'
import { useFormRuntime } from './form-runtime'
import type { DocumentDataSource } from './document-client'
import type { RuntimeField } from './metadata'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function createRuntime(fetchReferenceValues: ReturnType<typeof vi.fn>) {
  return useFormRuntime({
    getDataSource: () => ({ fetchReferenceValues } as unknown as DocumentDataSource),
    getDoctype: () => 'Generic Document',
  })
}

const referenceField: RuntimeField = {
  name: 'reference',
  type: 'link',
  target: 'Referenced Document',
}
const targetFields: RuntimeField[] = [
  referenceField,
  { name: 'description', type: 'input', fetchFrom: { linkField: 'reference', sourceField: 'description' } },
]

describe('FormRuntime Fetch From', () => {
  // 场景：连续切换关联记录时，较早请求的迟到响应不能覆盖较新的选择。
  it('只应用同一关联字段最后一次请求的结果', async () => {
    const first = deferred<{ values: Record<string, unknown> }>()
    const second = deferred<{ values: Record<string, unknown> }>()
    const fetchValues = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const form = createRuntime(fetchValues)
    const record = { reference: 'REF-A', description: '' }
    // Given 第一次引用记录请求已经发出
    const firstRequest = form.fetchFromLink(referenceField, 'reference', 'reference', record, targetFields, 'REF-A')
    // When 用户改选另一条引用记录并发出第二次请求
    record.reference = 'REF-B'
    const secondRequest = form.fetchFromLink(referenceField, 'reference', 'reference', record, targetFields, 'REF-B')
    second.resolve({ values: { description: '第二条记录的说明' } })
    await secondRequest
    first.resolve({ values: { description: '第一条记录的说明' } })
    await firstRequest
    // Then 只有最后一次选择的结果生效
    expect(record.description).toBe('第二条记录的说明')
  })

  // 场景：自动带出请求期间用户手动编辑目标字段时，迟到响应不能覆盖手动输入。
  it('手动修改目标字段后保留用户输入', async () => {
    const pending = deferred<{ values: Record<string, unknown> }>()
    const form = createRuntime(vi.fn().mockReturnValue(pending.promise))
    const record = { reference: 'REF-A', description: '' }
    // Given 自动带出请求已经发出
    const request = form.fetchFromLink(referenceField, 'reference', 'reference', record, targetFields, 'REF-A')
    // When 用户在请求返回前手动修改目标字段
    record.description = '用户自定义说明'
    form.markManual(record, 'description')
    pending.resolve({ values: { description: '服务端说明' } })
    await request
    // Then 用户输入保持不变
    expect(record.description).toBe('用户自定义说明')
  })

  // 场景：切换单据后，旧单据尚未完成的自动带出响应不能写入当前单据。
  it('切换单据后忽略旧单据的迟到响应', async () => {
    const pending = deferred<{ values: Record<string, unknown> }>()
    const form = createRuntime(vi.fn().mockReturnValue(pending.promise))
    const record = { reference: 'REF-A', description: '' }
    // Given 旧单据的自动带出请求已经发出
    const request = form.fetchFromLink(referenceField, 'reference', 'reference', record, targetFields, 'REF-A')
    // When Runtime 开始加载另一张单据
    form.beginDocument()
    pending.resolve({ values: { description: '旧单据说明' } })
    await request
    // Then 旧响应不再修改原单据数据
    expect(record.description).toBe('')
  })

  // 场景：明细行删除后，该行未完成的自动带出请求不能写入已删除行。
  it('删除明细行后使该行的 Fetch From 请求失效', async () => {
    const pending = deferred<{ values: Record<string, unknown> }>()
    const form = createRuntime(vi.fn().mockReturnValue(pending.promise))
    const removed = { reference: 'REF-A', description: '' }
    const other = { reference: 'REF-B', description: '' }
    // Given 某条明细行的自动带出请求已经发出
    const request = form.fetchFromLink(referenceField, 'lines.reference', 'lines.row-a.reference', removed, targetFields, 'REF-A')
    // When 删除该明细行并使其 Runtime 请求失效
    form.invalidateFetchFromPrefix('lines.row-a.')
    pending.resolve({ values: { description: '已删除行说明' } })
    await request
    // Then 已删除行和其他明细行均不受迟到响应影响
    expect(removed.description).toBe('')
    expect(other.description).toBe('')
  })

  // 场景：Link 搜索与 Fetch From 共用文档生命周期，但各自请求键互不覆盖。
  it('统一管理请求生命周期并隔离搜索与自动带出请求', async () => {
    const pending = deferred<{ values: Record<string, unknown> }>()
    const form = createRuntime(vi.fn().mockReturnValue(pending.promise))
    const record = { reference: 'REF-A', description: '' }
    // Given 同一个 Link 字段同时存在搜索请求和 Fetch From 请求
    const search = form.beginLinkSearch('reference')
    const fetch = form.fetchFromLink(referenceField, 'reference', 'reference', record, targetFields, 'REF-A')
    // When 自动带出请求完成
    pending.resolve({ values: { description: '已带出的说明' } })
    await fetch
    // Then 两种请求由同一 Runtime 生命周期跟踪且不会相互取消
    expect(form.isRequestCurrent(search)).toBe(true)
    expect(record.description).toBe('已带出的说明')
  })

  // 场景：顶层 Link 的 Fetch From 请求应携带当前单据的动态过滤依赖值。
  it('按顶层字段作用域传递 Fetch From 过滤上下文', async () => {
    const fetchValues = vi.fn().mockResolvedValue({ values: { description: '档案说明' } })
    const form = createRuntime(fetchValues)
    const filteredField: RuntimeField = {
      ...referenceField,
      filters: { warehouse: { field: 'warehouse' } },
    }
    const record = { reference: 'REF-A', warehouse: 'WH-A', description: '' }

    // Given 顶层单据已填写动态过滤依赖字段
    // When 选择顶层 Link 记录并执行 Fetch From
    await form.fetchFromLink(filteredField, 'reference', 'reference', record, [
      filteredField,
      targetFields[1]!,
    ], 'REF-A')

    // Then 请求上下文包含顶层字段值和完整来源字段路径
    expect(fetchValues).toHaveBeenCalledWith('Referenced Document', 'REF-A', {
      sourceDoctype: 'Generic Document',
      sourceField: 'reference',
      sourceValues: { warehouse: 'WH-A' },
    })
  })

  // 场景：明细行 Link 的 Fetch From 请求应从当前行读取动态过滤依赖值。
  it('按明细行字段作用域传递 Fetch From 过滤上下文', async () => {
    const fetchValues = vi.fn().mockResolvedValue({ values: { description: '档案说明' } })
    const form = createRuntime(fetchValues)
    const filteredField: RuntimeField = {
      ...referenceField,
      filters: { warehouse: { field: 'warehouse' } },
    }
    const row = { reference: 'REF-A', warehouse: 'WH-B', description: '' }

    // Given 明细行已填写自身的动态过滤依赖字段
    // When 选择该行的 Link 记录并执行 Fetch From
    await form.fetchFromLink(filteredField, 'items.reference', 'items.row-a.reference', row, [
      filteredField,
      targetFields[1]!,
    ], 'REF-A')

    // Then 请求上下文使用当前行的字段值和子表来源路径
    expect(fetchValues).toHaveBeenCalledWith('Referenced Document', 'REF-A', {
      sourceDoctype: 'Generic Document',
      sourceField: 'items.reference',
      sourceValues: { warehouse: 'WH-B' },
    })
  })

})