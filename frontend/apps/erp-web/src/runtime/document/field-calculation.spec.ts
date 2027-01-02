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

  it('汇总字段缺少持久化值时，按子字段计算定义即时计算行金额', () => {
    const document = { rows: [{ units: 2, rate: 12.5 }] }
    const fields: RuntimeField[] = [{
      name: 'rows',
      type: 'table',
      childFields: [{
        name: 'line_total',
        type: 'money',
        calculation: { operation: 'multiply', fields: ['units', 'rate'], precision: 2 },
      }],
    }]
    expect(evaluateFieldCalculation({
      operation: 'sum',
      table: 'rows',
      field: 'line_total',
      precision: 2,
    }, document, undefined, fields[0]?.childFields)).toBe('25.00')
  })

  it('使用精确十进制乘法，避免 1.005 等浮点舍入偏差', () => {
    expect(evaluateFieldCalculation({
      operation: 'multiply',
      fields: ['quantity', 'price'],
      precision: 2,
    }, {}, { quantity: '1', price: '1.005' })).toBe('1.01')
  })

  it('使用精确十进制汇总，避免浮点累加误差', () => {
    expect(evaluateFieldCalculation({
      operation: 'sum',
      table: 'entries',
      field: 'amount',
      precision: 2,
    }, { entries: [{ amount: '0.1' }, { amount: '0.2' }] })).toBe('0.30')
  })

  it('支持负数的 HALF_UP 舍入和配置精度', () => {
    expect(evaluateFieldCalculation({
      operation: 'multiply',
      fields: ['quantity', 'price'],
      precision: 2,
    }, {}, { quantity: '-1', price: '1.005' })).toBe('-1.01')
  })

  it('先按来源字段精度归一化输入，再执行金额计算', () => {
    // Given：数量和单价都声明六位输入精度，数量值位于归一化边界。
    const calculationFields: RuntimeField[] = [
      { name: 'quantity', type: 'quantity', precision: 6 },
      { name: 'unit_price', type: 'money', precision: 6 },
    ]

    // When：使用通用十进制计算器执行金额预览。
    const result = evaluateFieldCalculation({
      operation: 'multiply',
      fields: ['quantity', 'unit_price'],
      precision: 2,
    }, {}, { quantity: '1.0000004', unit_price: '12500.000000' }, [], calculationFields)

    // Then：先按来源精度将数量归一化为 1.000000，预览金额与服务端一致。
    expect(result).toBe('12500.00')
  })

  it('按 Metadata 声明执行 HALF_EVEN 与方向性舍入', () => {
    const halfEven = evaluateFieldCalculation({
      operation: 'multiply', fields: ['quantity', 'price'], precision: 2, roundingMode: 'HALF_EVEN',
    }, {}, { quantity: '1', price: '1.005' })
    const ceiling = evaluateFieldCalculation({
      operation: 'multiply', fields: ['quantity', 'price'], precision: 2, roundingMode: 'CEILING',
    }, {}, { quantity: '1', price: '1.001' })
    const floor = evaluateFieldCalculation({
      operation: 'multiply', fields: ['quantity', 'price'], precision: 2, roundingMode: 'FLOOR',
    }, {}, { quantity: '-1', price: '1.001' })

    expect(halfEven).toBe('1.00')
    expect(ceiling).toBe('1.01')
    expect(floor).toBe('-1.01')
  })

  it('普通字段保持原值，不触发计算', () => {
    const field: RuntimeField = { name: 'description', type: 'input' }
    expect(calculatedFieldValue(field, {}, { description: '样例' })).toBe('样例')
  })
})
