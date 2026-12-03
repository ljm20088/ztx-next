import { describe, expect, it } from 'vitest'
import { calculatedFieldValue, evaluateFieldCalculation } from './field-calculation'
import type { RuntimeField } from './metadata'

describe('元数据字段计算', () => {
  it('按字段元数据计算明细行乘积，不依赖业务字段名称', () => {
    const row = { units: 2, rate: 12.5 }
    expect(evaluateFieldCalculation({
      operation: 'multiply',
      fields: ['units', 'rate'],
      precision: 2,
    }, {}, row)).toBe('25.00')
  })

  it('按字段元数据汇总任意子表字段', () => {
    const document = { entries: [{ net: 10.25 }, { net: 14.75 }] }
    expect(evaluateFieldCalculation({
      operation: 'sum',
      table: 'entries',
      field: 'net',
      precision: 2,
    }, document)).toBe('25.00')
  })

  it('普通字段保持原值，不触发计算', () => {
    const field: RuntimeField = { name: 'description', type: 'input' }
    expect(calculatedFieldValue(field, {}, { description: '样例' })).toBe('样例')
  })
})
