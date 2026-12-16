import { describe, expect, it } from 'vitest'
import {
  addIsoDateDays,
  addIsoDateMonths,
  getCalendarDates,
  getDateRangeForPreset,
  formatDateValue,
  getLocalTodayIsoDate,
  isIsoDate,
  parseIsoDate,
} from './date'

describe('ZTX ISO date utilities', () => {
  // 场景：纯日期只接受真实有效的 YYYY-MM-DD，不接受浏览器本地化格式。
  it('严格解析 ISO 日期并拒绝无效日期', () => {
    // Given ISO 日期、闰日、非法日历日期及区域化字符串。
    // When 解析日期。
    // Then 只接受真实有效的公历日期。
    expect(isIsoDate('2024-02-29')).toBe(true)
    expect(parseIsoDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 })
    expect(isIsoDate('2025-02-29')).toBe(false)
    expect(isIsoDate('2026/12/16')).toBe(false)
    expect(isIsoDate('12/16/2026')).toBe(false)
  })

  // 场景：纯日期的展示必须原样保留 ISO 日历值，不得经 UTC / 本地时区转换而偏移一天。
  it('展示纯日期时不进行时区转换', () => {
    // Given 纯日期字符串，不代表某个 UTC 时间点。
    const values = ['2026-01-01', '2026-12-31', '2024-02-29']
    // When 通过共享日期格式化工具展示。
    // Then 所有日期均保持原始 ISO 值，且本地“今天”按本地日历字段生成。
    expect(values.map(formatDateValue)).toEqual(values)
    const localDate = new Date(2026, 11, 16, 23, 59, 0)
    expect(getLocalTodayIsoDate(localDate)).toBe('2026-12-16')
  })

  // 场景：日期加减必须按公历日历计算，不能受到本地时区和夏令时影响。
  it('跨月、跨年及闰年执行纯日期加减', () => {
    // Given 月末、年末及闰年边界日期。
    // When 执行日历运算。
    // Then 结果保持 ISO 纯日期且无时区偏移。
    expect(addIsoDateDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addIsoDateDays('2024-03-01', -1)).toBe('2024-02-29')
    expect(addIsoDateMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addIsoDateMonths('2025-01-31', 1)).toBe('2025-02-28')
  })

  // 场景：月历以周一开头，并完整包含闰年二月的全部日期。
  it('生成周一开头的六周日历网格', () => {
    // Given 2024 年 2 月。
    // When 生成日历网格。
    const dates = getCalendarDates('2024-02-01')
    // Then 网格包含 42 天，周一开头且包含 2 月 29 日。
    expect(dates).toHaveLength(42)
    expect(dates[0]?.date).toBe('2024-01-29')
    expect(dates[0]?.inCurrentMonth).toBe(false)
    expect(dates.filter(item => item.inCurrentMonth)).toHaveLength(29)
    expect(dates.some(item => item.date === '2024-02-29')).toBe(true)
  })

  // 场景：相对日期快捷条件应转换为明确的闭区间，供既有 AND 筛选树执行。
  it('生成今天、昨天、本周、上周、本月、上月和滚动日期区间', () => {
    // Given 当前日期为周三 2026-12-16。
    const today = '2026-12-16'
    // When 计算相对日期范围。
    // Then 周区间周一开始、月区间包含完整自然月、滚动区间包含今天。
    expect(getDateRangeForPreset('today', today)).toEqual({ start: today, end: today })
    expect(getDateRangeForPreset('yesterday', today)).toEqual({ start: '2026-12-15', end: '2026-12-15' })
    expect(getDateRangeForPreset('this_week', today)).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(getDateRangeForPreset('last_week', today)).toEqual({ start: '2026-12-07', end: '2026-12-13' })
    expect(getDateRangeForPreset('this_month', today)).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(getDateRangeForPreset('last_month', today)).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(getDateRangeForPreset('last_7_days', today)).toEqual({ start: '2026-12-10', end: today })
    expect(getDateRangeForPreset('last_30_days', today)).toEqual({ start: '2026-11-17', end: today })
  })
})
