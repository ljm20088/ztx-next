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
      ],
      children: [{
        doctype: 'Purchase Order Item',
        parentField: 'items',
        fields: [
          { name: 'quantity', label: '数量', type: 'Quantity', required: true },
          { name: 'unit_price', label: '单价', type: 'Money' },
        ],
      }],
      views: {
        list: { fields: ['supplier', 'order_date'] },
        form: { sections: [
          { label: '基本信息', fields: ['supplier', 'order_date'] },
          { label: '采购明细', fields: ['items'] },
        ] },
      },
    })

    expect(result.doctype).toBe('Purchase Order')
    expect(result.list.columns).toEqual(['supplier', 'order_date'])
    expect(result.form.fields).toEqual(['supplier', 'order_date', 'items'])
    expect(result.form.sections.map(section => section.label)).toEqual(['基本信息', '采购明细'])
    expect(result.form.sections[1]?.fields).toEqual(['items'])
    expect(result.fields[0]?.target).toBe('Supplier')
    expect(result.fields.map(field => field.type)).toEqual(['link', 'date', 'table'])
    expect(result.fields[0]?.required).toBe(true)
    expect(result.fields[2]?.childFields?.map(field => field.type)).toEqual(['quantity', 'money'])
  })
})
