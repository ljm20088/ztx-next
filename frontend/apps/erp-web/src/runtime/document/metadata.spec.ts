import { describe, expect, it } from 'vitest'
import { normalizeMetadata } from './metadata'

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
})