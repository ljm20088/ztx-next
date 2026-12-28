import { describe, expect, it } from 'vitest'
import { useFormRuntimeState } from './form-runtime'

describe('useFormRuntimeState', () => {
  // 场景：初始化表单时按 Metadata 默认值建立单据，并清理上一张单据的状态。
  it('按字段默认值初始化单据并清理旧表单状态', () => {
    const form = useFormRuntimeState()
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
    const form = useFormRuntimeState()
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
    const form = useFormRuntimeState()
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
    const form = useFormRuntimeState()
    // Given 表单已保存快照
    form.initializeDefaults([{ name: 'order_date', type: 'date' }])
    form.saveSnapshot()
    // When 日期控件报告当前值无效
    form.invalidDateFields.order_date = true
    // Then 表单仍处于脏状态
    expect(form.isDirty.value).toBe(true)
  })
})
