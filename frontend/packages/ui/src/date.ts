export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'last_7_days'
  | 'last_30_days'

export interface IsoDateParts {
  year: number
  month: number
  day: number
}

export interface CalendarDate {
  date: string
  day: number
  inCurrentMonth: boolean
}

export interface DateRange {
  start: string
  end: string
}

const pad = (value: number) => String(value).padStart(2, '0')

export function parseIsoDate(value: string): IsoDateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) return null
  return { year, month, day }
}

export function isIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null
}

/** 纯日期以 ISO 字符串作为展示值，不通过 Date.toLocaleDateString 或时区转换。 */
export function formatDateValue(value: string): string {
  return value
}

export function getLocalTodayIsoDate(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function addIsoDateDays(value: string, days: number): string {
  const parts = parseIsoDate(value)
  if (!parts || !Number.isInteger(days)) return value
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

export function addIsoDateMonths(value: string, months: number): string {
  const parts = parseIsoDate(value)
  if (!parts || !Number.isInteger(months)) return value
  const first = new Date(Date.UTC(parts.year, parts.month - 1 + months, 1))
  const year = first.getUTCFullYear()
  const month = first.getUTCMonth()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return `${year}-${pad(month + 1)}-${pad(Math.min(parts.day, lastDay))}`
}

export function getCalendarDates(monthValue: string): CalendarDate[] {
  const parts = parseIsoDate(monthValue)
  if (!parts) return []
  const firstOfMonth = `${parts.year}-${pad(parts.month)}-01`
  const firstDate = new Date(Date.UTC(parts.year, parts.month - 1, 1))
  // 周一作为每周第一天，与中文日历的常见排列一致。
  const mondayOffset = (firstDate.getUTCDay() + 6) % 7
  const gridStart = addIsoDateDays(firstOfMonth, -mondayOffset)
  return Array.from({ length: 42 }, (_, index) => {
    const date = addIsoDateDays(gridStart, index)
    const dateParts = parseIsoDate(date)!
    return {
      date,
      day: dateParts.day,
      inCurrentMonth: dateParts.year === parts.year && dateParts.month === parts.month,
    }
  })
}

export function getDateRangeForPreset(
  preset: DateRangePreset,
  today = getLocalTodayIsoDate(),
): DateRange {
  const parts = parseIsoDate(today)
  if (!parts) return { start: today, end: today }
  const current = today
  const firstOfMonth = `${parts.year}-${pad(parts.month)}-01`
  const firstDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
  const mondayOffset = (firstDate.getUTCDay() + 6) % 7
  const weekStart = addIsoDateDays(current, -mondayOffset)
  const nextMonth = addIsoDateMonths(firstOfMonth, 1)
  const monthEnd = addIsoDateDays(nextMonth, -1)
  const previousMonth = addIsoDateMonths(firstOfMonth, -1)
  const previousMonthEnd = addIsoDateDays(firstOfMonth, -1)

  switch (preset) {
    case 'today': return { start: current, end: current }
    case 'yesterday': {
      const yesterday = addIsoDateDays(current, -1)
      return { start: yesterday, end: yesterday }
    }
    case 'this_week': return { start: weekStart, end: addIsoDateDays(weekStart, 6) }
    case 'last_week': {
      const start = addIsoDateDays(weekStart, -7)
      return { start, end: addIsoDateDays(start, 6) }
    }
    case 'this_month': return { start: firstOfMonth, end: monthEnd }
    case 'last_month': return { start: previousMonth, end: previousMonthEnd }
    case 'last_7_days': return { start: addIsoDateDays(current, -6), end: current }
    case 'last_30_days': return { start: addIsoDateDays(current, -29), end: current }
  }
}
