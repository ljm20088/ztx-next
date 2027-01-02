import { describe, expect, it, vi } from 'vitest'
import { isRuntimeFieldReadOnly, useFormRuntime } from './form-runtime'
import type { DocumentDataSource } from './document-client'
import type { RuntimeField } from './metadata'

function createRuntime(dataSource?: Partial<DocumentDataSource>, onError = vi.fn()) {
  return {
    form: useFormRuntime({
      getDataSource: () => ({ fetchReferenceValues: vi.fn(), searchReferences: vi.fn().mockResolvedValue({ items: [] }), ...dataSource } as unknown as DocumentDataSource),
      getDoctype: () => 'Generic Document',
      onError,
    }),
    onError,
  }
}

describe('useFormRuntimeState', () => {
  // 场景：初始化表单时按 Metadata 默认值建立单据，并清理上一张单据的状态。
  it('按字段默认值初始化单据并清理旧表单状态', () => {
    const { form } = createRuntime()
    // Given 当前表单残留上一张单据的数据、候选项和校验状态
    form.document.old_field = '旧值'
    form.linkLabels.supplier = '旧供应商'
    form.linkOptions.supplier = [{ id: 'old' }]
    form.fieldErrors.old_field = '旧错误'
    form.invalidDateFields.old_date = true
    form.linkLoading.supplier = true
    // When 使用当前 DocType 的 Metadata 字段初始化
    form.initializeDefaults([
      { name: 'supplier', type: 'link', defaultValue: 'SUP-001' },
      { name: 'items', type: 'table' },
      { name: 'remarks', type: 'input' },
    ])
    // Then 默认值生效，旧单据状态被清理
    expect(form.document).toEqual({ supplier: 'SUP-001', items: [], remarks: '' })
    expect(form.linkLabels).toEqual({})
    expect(form.linkOptions).toEqual({})
    expect(form.fieldErrors).toEqual({})
    expect(form.invalidDateFields).toEqual({})
    expect(form.linkLoading.supplier).toBe(false)
    expect(form.isDirty.value).toBe(false)
  })

  // 场景：修改单据或关联显示信息后，表单应进入脏状态。
  it('将单据值和 Link 显示信息纳入脏状态快照', () => {
    const { form } = createRuntime()
    // Given 表单已初始化并保存初始快照
    form.initializeDefaults([{ name: 'supplier', type: 'link' }])
    form.saveSnapshot()
    // When 用户修改单据值和 Link 显示标签
    form.document.supplier = 'supplier-id'
    form.linkLabels.supplier = '供应商甲'
    // Then 表单被标记为已修改
    expect(form.isDirty.value).toBe(true)
  })

  // 场景：放弃修改时，恢复快照并移除编辑期间新增的字段与 Link 标签。
  it('恢复快照时还原单据和 Link 显示信息', () => {
    const { form } = createRuntime()
    // Given 表单已保存快照
    form.initializeDefaults([{ name: 'supplier', type: 'link' }])
    form.document.supplier = 'supplier-id'
    form.linkLabels.supplier = '供应商甲'
    form.linkDescriptions.supplier = 'SUP-001'
    form.saveSnapshot()
    // When 编辑期间增加字段并修改 Link 显示信息后恢复
    form.document.temporary = '临时值'
    form.linkLabels.supplier = '供应商乙'
    form.linkDescriptions.supplier = 'SUP-002'
    form.restoreSnapshot()
    // Then 只保留快照中的单据和显示信息
    expect(form.document).toEqual({ supplier: 'supplier-id' })
    expect(form.linkLabels).toEqual({ supplier: '供应商甲' })
    expect(form.linkDescriptions).toEqual({ supplier: 'SUP-001' })
    expect(form.isDirty.value).toBe(false)
  })

  // 场景：无效日期即使没有改变单据值也必须阻止表单进入干净状态。
  it('将无效日期状态纳入脏状态判断', () => {
    const { form } = createRuntime()
    // Given 表单已保存快照
    form.initializeDefaults([{ name: 'order_date', type: 'date' }])
    form.saveSnapshot()
    // When 日期控件报告当前值无效
    form.invalidDateFields.order_date = true
    // Then 表单仍处于脏状态
    expect(form.isDirty.value).toBe(true)
  })
  // 场景：日期控件报告校验结果时，Runtime 应维护无效日期状态并清除对应字段错误。
  it('更新日期校验状态并清除字段错误', () => {
    const { form } = createRuntime()
    // Given 表单已初始化并保存快照，且字段存在校验错误
    form.initializeDefaults([{ name: 'order_date', type: 'date' }])
    form.saveSnapshot()
    form.fieldErrors.order_date = '日期格式错误'
    // When 日期输入报告无效
    form.setDateValidation('order_date', true)
    // Then 无效日期状态被记录且表单进入 dirty
    expect(form.invalidDateFields.order_date).toBe(true)
    expect(form.isDirty.value).toBe(true)
    // When 日期输入恢复有效并清除字段错误
    form.setDateValidation('order_date', false)
    form.clearFieldError('order_date')
    // Then 日期无效状态与字段错误均被清理
    expect(form.invalidDateFields.order_date).toBeUndefined()
    expect(form.fieldErrors.order_date).toBeUndefined()
    expect(form.isDirty.value).toBe(false)
  })

  // 场景：服务端返回字段错误时，Runtime 统一写入与清理错误状态。
  it('批量设置并清除服务端字段错误', () => {
    const { form } = createRuntime()
    // Given 表单存在旧字段错误
    form.fieldErrors.old_field = '旧错误'
    // When 写入服务端返回的字段错误
    form.setFieldErrors([
      { field: 'supplier', message: '供应商不能为空' },
      { field: 'order_date', message: '日期无效' },
    ])
    // Then 新错误被写入且旧错误仍保留，允许增量合并
    expect(form.fieldErrors).toEqual({ old_field: '旧错误', supplier: '供应商不能为空', order_date: '日期无效' })
    // When 清除本轮保存前的所有字段错误
    form.clearFieldErrors()
    // Then 字段错误状态为空
    expect(form.fieldErrors).toEqual({})
  })

  // 场景：删除明细行时，只清理该行路径下的字段错误，不影响其他行或顶层字段。
  it('按字段路径前缀清理明细行错误', () => {
    const { form } = createRuntime()
    // Given 表单存在顶层字段和多条明细行的错误
    form.setFieldErrors([
      { field: 'supplier', message: '供应商无效' },
      { field: 'items[0].item', message: '物料无效' },
      { field: 'items[0].qty', message: '数量无效' },
      { field: 'items[1].item', message: '物料不能为空' },
    ])
    // When 清理第一条明细行的错误
    form.clearFieldErrorsByPrefix('items[0].')
    // Then 仅第一条明细行的错误被清理
    expect(form.fieldErrors).toEqual({
      supplier: '供应商无效',
      'items[1].item': '物料不能为空',
    })
  })

  // 场景：Runtime 创建明细行时按子字段 Metadata 默认值初始化并分配稳定身份。
  it('创建具有默认值和稳定运行时身份的明细行', () => {
    const { form } = createRuntime()
    const table = { name: 'items', type: 'table', childFields: [
      { name: 'item', type: 'link', defaultValue: 'item-1' },
      { name: 'quantity', type: 'quantity' },
    ] } as RuntimeField
    // Given 当前单据包含一个 Metadata 明细表字段
    // When Runtime 新增明细行
    const row = form.addDetailRow(table)!
    // Then 子字段默认值生效，行身份稳定且不会写入业务数据
    expect(row).toEqual({ item: 'item-1', quantity: '' })
    expect(form.detailRowKey(row)).toBe(form.detailRowKey(row))
    expect(row).not.toHaveProperty('rowKey')
    expect(form.document.items).toEqual([row])
  })

  // 场景：删除明细行只失效该行请求并清理对应状态，不影响其他行。
  it('删除明细行时隔离清理该行 Link 状态', async () => {
    let resolveRemoved!: (value: { items: Array<{ id: string; label: string }> }) => void
    const pending = new Promise<{ items: Array<{ id: string; label: string }> }>(resolve => { resolveRemoved = resolve })
    const searchReferences = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce({ items: [{ id: 'kept', label: '保留候选项' }] })
    const { form } = createRuntime({ searchReferences })
    const table = { name: 'items', type: 'table', childFields: [{ name: 'supplier', type: 'link', target: 'Supplier' }] } as RuntimeField
    // Given 两条明细行分别有 Link 搜索请求
    const removed = form.addDetailRow(table)!
    const kept = form.addDetailRow(table)!
    const removedKey = 'items.' + form.detailRowKey(removed) + '.supplier'
    const keptKey = 'items.' + form.detailRowKey(kept) + '.supplier'
    const removedSearch = form.searchLink('Supplier', removedKey, '旧', table.childFields![0]!, 'items.supplier', removed)
    await form.searchLink('Supplier', keptKey, '新', table.childFields![0]!, 'items.supplier', kept)
    // When 删除第一条明细行，旧请求随后返回
    form.removeDetailRow(table, 0)
    resolveRemoved({ items: [{ id: 'stale', label: '过期候选项' }] })
    await removedSearch
    // Then 被删行状态被清理，另一行候选项仍保留，旧响应不能重新写入
    expect(form.linkOptions[removedKey]).toBeUndefined()
    expect(form.linkLoading[removedKey]).toBeUndefined()
    expect(form.linkOptions[keptKey]).toEqual([{ id: 'kept', label: '保留候选项' }])
    expect(form.document.items).toEqual([kept])
  })

  // 场景：readOnlyAfterCreate 只在已有单据生效，显式 readOnly 在新建和编辑时均生效。
  it('按单据生命周期统一判断主表与子表字段只读状态', () => {
    const createdOnly = { readOnlyAfterCreate: true }
    const alwaysReadOnly = { readOnly: true }
    // Given 当前字段分别声明创建后只读和始终只读
    // When 在新建单据阶段判断
    // Then 创建后只读字段仍可填写，始终只读字段不可填写
    expect(isRuntimeFieldReadOnly(createdOnly, false)).toBe(false)
    expect(isRuntimeFieldReadOnly(alwaysReadOnly, false)).toBe(true)
    // When 单据保存后再次进入编辑
    // Then 创建后只读字段也不可填写
    expect(isRuntimeFieldReadOnly(createdOnly, true)).toBe(true)
    expect(isRuntimeFieldReadOnly(alwaysReadOnly, true)).toBe(true)
  })

  // 场景：Link 搜索应把当前表单作用域值传给数据源，并更新候选项。
  it('按字段 Metadata 过滤条件执行作用域内的 Link 搜索', async () => {
    const searchReferences = vi.fn().mockResolvedValue({ items: [{ id: 'supplier-1', label: '供应商甲' }] })
    const { form } = createRuntime({ searchReferences })
    const field = { name: 'supplier', type: 'link', filters: { enabled: 'true', category: { field: 'supplier_category' } } } as RuntimeField
    const record = { supplier_category: 'raw_material' }
    // Given 当前表单已填写动态过滤依赖字段
    // When 搜索供应商候选项
    await form.searchLink('Supplier', 'supplier', '甲', field, 'supplier', record)
    // Then 数据源收到当前 DocType、字段路径及依赖值，候选项由 Runtime 维护
    expect(searchReferences).toHaveBeenCalledWith('Supplier', '甲', 20, {
      sourceDoctype: 'Generic Document',
      sourceField: 'supplier',
      sourceValues: { supplier_category: 'raw_material' },
    })
    expect(form.linkOptions.supplier).toEqual([{ id: 'supplier-1', label: '供应商甲' }])
    expect(form.linkLoading.supplier).toBe(false)
  })

  // 场景：同一 Link 字段连续搜索时，迟到的旧响应不能覆盖新候选项。
  it('只接受最后一次 Link 搜索响应', async () => {
    let resolveFirst!: (value: { items: Array<{ id: string; label: string }> }) => void
    const first = new Promise<{ items: Array<{ id: string; label: string }> }>(resolve => { resolveFirst = resolve })
    const searchReferences = vi.fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce({ items: [{ id: 'new', label: '新结果' }] })
    const { form } = createRuntime({ searchReferences })
    const field = { name: 'supplier', type: 'link' } as RuntimeField
    // Given 同一字段的第一次搜索尚未返回
    const earlier = form.searchLink('Supplier', 'supplier', '旧', field, 'supplier', {})
    // When 第二次搜索先返回，第一次搜索随后才返回
    await form.searchLink('Supplier', 'supplier', '新', field, 'supplier', {})
    resolveFirst({ items: [{ id: 'old', label: '旧结果' }] })
    await earlier
    // Then 旧响应不会覆盖最新候选项
    expect(form.linkOptions.supplier).toEqual([{ id: 'new', label: '新结果' }])
    expect(form.linkLoading.supplier).toBe(false)
  })

  // 场景：动态过滤依赖字段变化时，Runtime 自动刷新仍处于搜索状态的候选项。
  it('依赖字段变化时刷新 Link 搜索上下文', async () => {
    const searchReferences = vi.fn()
      .mockResolvedValueOnce({ items: [{ id: 'old', label: '旧候选项' }] })
      .mockResolvedValueOnce({ items: [{ id: 'new', label: '新候选项' }] })
    const { form } = createRuntime({ searchReferences })
    const field = { name: 'supplier', type: 'link', filters: { category: { field: 'supplier_category' } } } as RuntimeField
    const record = form.document
    record.supplier_category = 'raw_material'
    // Given 当前 Link 搜索已按原依赖值完成
    await form.searchLink('Supplier', 'supplier', '甲', field, 'supplier', record)
    // When 过滤依赖字段发生变化
    record.supplier_category = 'service'
    await Promise.resolve()
    await Promise.resolve()
    // Then Runtime 自动以新依赖值再次搜索并更新候选项
    expect(searchReferences).toHaveBeenLastCalledWith('Supplier', '甲', 20, {
      sourceDoctype: 'Generic Document', sourceField: 'supplier', sourceValues: { supplier_category: 'service' },
    })
    expect(form.linkOptions.supplier).toEqual([{ id: 'new', label: '新候选项' }])
  })

  // 场景：切换单据后，旧单据的 Link 搜索响应不能写入新表单。
  it('在切换单据后丢弃旧 Link 搜索响应', async () => {
    let resolveSearch!: (value: { items: Array<{ id: string; label: string }> }) => void
    const pending = new Promise<{ items: Array<{ id: string; label: string }> }>(resolve => { resolveSearch = resolve })
    const searchReferences = vi.fn().mockReturnValue(pending)
    const { form } = createRuntime({ searchReferences })
    const field = { name: 'supplier', type: 'link' } as RuntimeField
    // Given 旧单据的 Link 搜索请求仍在执行
    const request = form.searchLink('Supplier', 'supplier', '甲', field, 'supplier', {})
    // When Runtime 开始加载另一张单据
    form.beginDocument()
    form.linkOptions.supplier = [{ id: 'current', label: '当前单据候选项' }]
    resolveSearch({ items: [{ id: 'stale', label: '旧单据候选项' }] })
    await request
    // Then 旧响应不覆盖新单据候选项
    expect(form.linkOptions.supplier).toEqual([{ id: 'current', label: '当前单据候选项' }])
  })

})