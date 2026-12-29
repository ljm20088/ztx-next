import { describe, expect, it, vi } from 'vitest'
import { useFormRuntime } from './form-runtime'
import type { DocumentDataSource } from './document-client'

function createRuntime() {
  return useFormRuntime({
    getDataSource: () => ({ fetchReferenceValues: vi.fn() } as unknown as DocumentDataSource),
    getDoctype: () => 'Generic Document',
  })
}

describe('useFormRuntimeState', () => {
  // 场景：初始化表单时按 Metadata 默认值建立单据，并清理上一张单据的状态。
  it('按字段默认值初始化单据并清理旧表单状态', () => {
    const form = createRuntime()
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
    const form = createRuntime()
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
    const form = createRuntime()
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
    const form = createRuntime()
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
    const form = createRuntime()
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
    const form = createRuntime()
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
    const form = createRuntime()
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


})