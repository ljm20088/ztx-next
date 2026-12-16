import { describe, expect, it } from 'vitest'
import { normalizeMetadata, numberInputStep } from './metadata'

describe('Runtime metadata numeric input rules', () => {
  // 场景：Metadata 可配置金额、数量及小数精度，且生成明确的 HTML step。
  it('按字段精度生成数字步进间隔', () => {
    // Given 不同精度的金额、数量和小数字段。
    const definition = normalizeMetadata({
      doctype: 'Purchase Order',
      fields: [
        { name: 'amount', type: 'Money' },
        { name: 'quantity', type: 'Quantity' },
        { name: 'weight', type: 'Decimal', precision: 3, showStepper: true },
        { name: 'ratio', type: 'Decimal', precision: 0 },
      ],
    })
    // When 计算输入步进并读取 Metadata 配置。
    // Then 金额默认两位、数量默认整数，小数按字段精度，且 UA spinner 仅显式启用。
    expect(numberInputStep(definition.fields[0])).toBe('0.01')
    expect(numberInputStep(definition.fields[1])).toBe('any')
    expect(numberInputStep(definition.fields[2])).toBe('0.001')
    expect(numberInputStep(definition.fields[3])).toBe('1')
    expect(definition.fields[2]?.showStepper).toBe(true)
    expect(numberInputStep({ type: 'input' })).toBeUndefined()
    expect(numberInputStep({ type: 'decimal' })).toBe('any')
  })
})
