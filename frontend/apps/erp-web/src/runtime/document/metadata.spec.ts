import { describe, expect, it } from 'vitest'
import { normalizeMetadata, numberInputStep } from './metadata'

describe('normalizeMetadata', () => {
  it('maps canonical DocType fields, views and child DocType fields to the ERP view model', () => {
    const result = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'supplier', label: '供应商', type: 'Link', required: true, target: 'Supplier' },
        { name: 'order_date', label: '采购日期', type: 'Date' },
        { name: 'items', label: '采购明细', type: 'Table', target: 'Purchase Order Item' },
        { name: 'grand_total', label: '合计', type: 'Money', readOnly: true, calculation: { operation: 'sum', table: 'items', field: 'line_total', precision: 2 } },
      ],
      children: [{
        doctype: 'Purchase Order Item',
        parentField: 'items',
        fields: [
          { name: 'quantity', label: '数量', type: 'Quantity', required: true },
          { name: 'unit_price', label: '单价', type: 'Money' },
          { name: 'line_total', label: '行金额', type: 'Money', readOnly: true, calculation: { operation: 'multiply', fields: ['quantity', 'unit_price'], precision: 2 } },
        ],
      }],
      views: {
        list: {
          fields: [
            'supplier',
            { field: 'order_date', width: 144, minWidth: 120, maxWidth: 200 },
          ],
          primaryField: 'supplier',
          pinnedColumns: ['supplier'],
          quickFilters: [
            { field: 'supplier', width: 220 },
            { field: 'order_date', label: '日期', placeholder: '选择日期' },
          ],
        },
        form: { statusField: 'document_state', editableValues: ['Open'], statusLabels: { Open: '进行中' }, sections: [
          { label: '基本信息', fields: ['supplier', 'order_date'] },
          { label: '采购明细', fields: ['items'] },
        ] },
      },
    })

    expect(result.doctype).toBe('Purchase Order')
    expect(result.list.columns).toEqual(['supplier', 'order_date'])
    expect(result.list.primaryField).toBe('supplier')
    expect(result.list.pinnedColumns).toEqual(['supplier'])
    expect(result.list.quickFilters).toEqual([
      { field: 'supplier', label: undefined, placeholder: undefined, width: 220 },
      { field: 'order_date', label: '日期', placeholder: '选择日期', width: undefined },
    ])
    expect(result.list.columnOptions.order_date).toEqual({
      field: 'order_date', width: 144, minWidth: 120, maxWidth: 200, pinned: false,
    })
    expect(result.form.fields).toEqual(['supplier', 'order_date', 'items'])
    expect(result.form.sections.map(section => section.label)).toEqual(['基本信息', '采购明细'])
    expect(result.form.sections[1]?.fields).toEqual(['items'])
    expect(result.form.statusField).toBe('document_state')
    expect(result.form.editableValues).toEqual(['Open'])
    expect(result.form.statusLabels.Open).toBe('进行中')
    expect(result.fields[0]?.target).toBe('Supplier')
    expect(result.fields.map(field => field.type)).toEqual(['link', 'date', 'table', 'money'])
    expect(result.fields[0]?.required).toBe(true)
    expect(result.fields[0]?.min).toBeUndefined()
    expect(result.fields[2]?.childFields?.map(field => field.type)).toEqual(['quantity', 'money', 'money'])
    expect(result.fields[2]?.childFields?.[2]?.calculation).toEqual({ operation: 'multiply', fields: ['quantity', 'unit_price'], precision: 2 })
    expect(result.fields[3]?.calculation).toEqual({ operation: 'sum', table: 'items', field: 'line_total', precision: 2 })
  })

  it('maps supported quick-filter field types to their runtime controls in Metadata order', () => {
    const result = normalizeMetadata({
      doctype: 'Quick Filter Types',
      fields: [
        { name: 'title', label: '标题', type: 'Text' },
        { name: 'supplier', label: '供应商', type: 'Link', target: 'Supplier' },
        { name: 'status', label: '状态', type: 'Select', options: ['Active', 'Disabled'] },
        { name: 'due_date', label: '到期日期', type: 'Date' },
        { name: 'unit_price', label: '单价', type: 'Money' },
        { name: 'quantity', label: '数量', type: 'Quantity' },
        { name: 'ratio', label: '比例', type: 'Decimal' },
      ],
      views: {
        list: {
          fields: ['title', 'supplier', 'status', 'due_date', 'unit_price', 'quantity', 'ratio'],
          quickFilters: [
            { field: 'title' },
            { field: 'supplier' },
            { field: 'status' },
            { field: 'due_date' },
            { field: 'unit_price' },
            { field: 'quantity' },
            { field: 'ratio' },
          ],
        },
      },
    })

    expect(result.list.quickFilters.map(item => item.field)).toEqual([
      'title', 'supplier', 'status', 'due_date', 'unit_price', 'quantity', 'ratio',
    ])
    expect(result.fields.map(field => field.type)).toEqual([
      'input', 'link', 'select', 'date', 'money', 'quantity', 'decimal',
    ])
  })
  // 场景：数字字段的最小值和最大值应以十进制字符串保留，避免元数据解析丢失精度。
  it('保留数字字段边界的小数精度', () => {
    // Given 一个金额字段及一个明细数量字段配置精确边界。
    const definition = normalizeMetadata({
      doctype: 'Bounded Numbers',
      fields: [
        { name: 'amount', type: 'Money', min: '-0.10', max: '999999999999.99' },
        { name: 'items', type: 'Table', target: 'Bounded Number Item' },
      ],
      children: [{
        doctype: 'Bounded Number Item',
        parentField: 'items',
        fields: [{ name: 'quantity', type: 'Quantity', min: '0.001', max: '1000000.125' }],
      }],
    })

    // Then 父级与明细边界均以字符串保存，不能转换成 JavaScript 浮点数。
    expect(definition.fields[0]?.min).toBe('-0.10')
    expect(definition.fields[0]?.max).toBe('999999999999.99')
    expect(definition.fields[1]?.childFields?.[0]?.min).toBe('0.001')
    expect(definition.fields[1]?.childFields?.[0]?.max).toBe('1000000.125')
  })

  // 场景：Metadata 应保存字段精度与 spinner 策略，并为金额 / 数量 / 小数生成正确的 step。
  it('按字段精度生成数字步进间隔', () => {
    // Given 不同精度的金额、数量和小数字段。
    const definition = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'amount', type: 'Money' },
        { name: 'quantity', type: 'Quantity' },
        { name: 'weight', type: 'Decimal', precision: 3, showStepper: true },
        { name: 'ratio', type: 'Decimal', precision: 0 },
        { name: 'step_quantity', type: 'Quantity', showStepper: true },
      ],
    })
    // When 计算输入步进并读取 Metadata 配置。
    // Then 金额默认两位、数量默认不限制，显式小数精度按精度计算。
    expect(numberInputStep(definition.fields[0])).toBe('0.01')
    expect(numberInputStep(definition.fields[1])).toBe('any')
    expect(numberInputStep(definition.fields[2])).toBe('0.001')
    expect(numberInputStep(definition.fields[3])).toBe('1')
    expect(numberInputStep(definition.fields[4])).toBe('1')
    expect(definition.fields[2]?.showStepper).toBe(true)
    expect(numberInputStep({ type: 'input' })).toBeUndefined()
    expect(numberInputStep({ type: 'decimal' })).toBe('any')
  })


  it('preserves explicit business number fields without injecting a generic code field', () => {
    const result = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'purchase_order_no', label: '采购订单号', type: 'Text', required: true, unique: true },
        { name: 'subject', label: '主题', type: 'Text' },
      ],
      views: { list: { fields: ['purchase_order_no', 'subject'] } },
    })

    expect(result.list.columns).toEqual(['purchase_order_no', 'subject'])
    expect(result.fields[0]).toMatchObject({
      name: 'purchase_order_no',
      label: '采购订单号',
      type: 'input',
      required: true,
      unique: true,
    })
    expect(result.fields.some(field => field.name === 'code')).toBe(false)
    expect(result.fields[1]?.name).toBe('subject')
  })

})
