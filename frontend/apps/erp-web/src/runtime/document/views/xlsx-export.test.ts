import { describe, expect, it } from 'vitest'
import { createXlsxWorkbook } from './xlsx-export'

describe('createXlsxWorkbook', () => {
  it('生成可识别的 XLSX ZIP 工作簿，并保留表头、行数据和安全文本', () => {
    const bytes = createXlsxWorkbook(
      ['供应商', '数量', '备注'],
      [['供应商 A', 12.5, '=HYPERLINK("bad")']],
      '采购订单',
    )
    const content = new TextDecoder().decode(bytes)

    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    expect(content).toContain('[Content_Types].xml')
    expect(content).toContain('xl/worksheets/sheet1.xml')
    expect(content).toContain('name="采购订单"')
    expect(content).toContain('<t xml:space="preserve">供应商 A</t>')
    expect(content).toContain('<c r="B2"><v>12.5</v></c>')
    expect(content).toContain('&quot;bad&quot;')
    expect(content).not.toContain('<f>HYPERLINK')
  })

  it('正确处理超过 Z 列的字段和空值', () => {
    const bytes = createXlsxWorkbook(
      Array.from({ length: 27 }, (_, index) => '字段 ' + index),
      [Array.from({ length: 27 }, (_, index) => index === 26 ? null : '值')],
    )
    const content = new TextDecoder().decode(bytes)

    expect(content).toContain('<c r="AA1"')
    expect(content).toContain('<c r="AA2" t="inlineStr"><is><t xml:space="preserve"></t></is></c>')
  })
})
