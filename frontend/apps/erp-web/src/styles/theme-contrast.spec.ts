import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const theme = readFileSync(new URL('../../../../packages/design-tokens/theme.css', import.meta.url), 'utf8')
const tokens = Object.fromEntries(
  [...theme.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
)

function luminance(hex: string): number {
  const channels = hex.replace('#', '').match(/.{2}/g)?.map(channel => Number.parseInt(channel, 16) / 255) ?? []
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

function contrastRatio(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

describe('ZTX Design Tokens', () => {
  // 场景：设计 Token 的文字颜色用于实际背景时，应满足 WCAG 2.2 AA 对比度。
  it('普通文字组合达到 4.5:1，对状态图标达到 3:1', () => {
    // Given 全局主题中定义的前景色和背景色组合。
    const textPairs: Array<[string, string]> = [
      ['ztx-text', 'ztx-page'],
      ['ztx-text-secondary', 'ztx-page'],
      ['ztx-muted', 'ztx-page'],
      ['ztx-primary', 'ztx-on-primary'],
      ['ztx-success-text', 'ztx-success-soft'],
      ['ztx-warning-text', 'ztx-warning-soft'],
      ['ztx-danger-text', 'ztx-danger-soft'],
      ['ztx-status-muted', 'ztx-surface'],
      ['ztx-number-muted', 'ztx-surface'],
      ['ztx-number-accent', 'ztx-surface'],
    ]
    const iconPairs: Array<[string, string]> = [['ztx-icon-muted', 'ztx-surface']]

    // When 按 WCAG 相对亮度公式计算对比度。
    const textResults = textPairs.map(([foreground, background]) => ({
      foreground,
      background,
      ratio: contrastRatio(tokens[foreground], tokens[background]),
    }))
    const iconResults = iconPairs.map(([foreground, background]) => ({
      foreground,
      background,
      ratio: contrastRatio(tokens[foreground], tokens[background]),
    }))

    // Then 普通文字至少 4.5:1，非文本图形至少 3:1。
    for (const result of textResults) {
      expect(result.ratio, result.foreground + ' on ' + result.background).toBeGreaterThanOrEqual(4.5)
    }
    for (const result of iconResults) {
      expect(result.ratio, result.foreground + ' on ' + result.background).toBeGreaterThanOrEqual(3)
    }
  })

  // 场景：常用字号层级应由语义 Token 统一定义。
  it('建立 22 / 16 / 13 / 12px 常用字号层级', () => {
    // Given 页面标题、区块标题、正文和辅助文字 Token。
    // When 读取主题变量。
    // Then 常用层级固定为 22 / 16 / 13 / 12px。
    expect(tokens['ztx-font-size-page-title']).toBe('22px')
    expect(tokens['ztx-font-size-section-title']).toBe('16px')
    expect(tokens['ztx-font-size-body']).toBe('13px')
    expect(tokens['ztx-font-size-caption']).toBe('12px')
  })

  // 场景：常用间距档位必须遵循 4px 基础倍数。
  it('常用间距档位均为 4px 的整数倍', () => {
    // Given 统一的 4px 间距 Token。
    const names = ['ztx-space-1', 'ztx-space-2', 'ztx-space-3', 'ztx-space-4', 'ztx-space-5', 'ztx-space-6', 'ztx-space-8']
    // When 将 Token 值转换为像素。
    const values = names.map(name => Number.parseFloat(tokens[name]))
    // Then 所有间距值均为 4px 的整数倍。
    expect(values).toEqual([4, 8, 12, 16, 20, 24, 32])
    expect(values.every(value => value % 4 === 0)).toBe(true)
  })
})
