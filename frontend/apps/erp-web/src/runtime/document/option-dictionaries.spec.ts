import { describe, expect, it } from 'vitest'
import { getFieldOptionOptions, getOptionLabel } from './option-dictionaries'

describe('shared option dictionaries', () => {
  it('translates stable workflow status codes through one shared dictionary', () => {
    expect(getOptionLabel('workflow_status', 'Draft')).toBe('草稿')
    expect(getOptionLabel('workflow_status', 'In Progress')).toBe('进行中')
    expect(getOptionLabel('workflow_status', 'Completed')).toBe('已完成')
  })

  it('translates record status and keeps unknown dictionary values unchanged', () => {
    expect(getOptionLabel('record_status', 'Active')).toBe('启用')
    expect(getOptionLabel('record_status', 'Disabled')).toBe('停用')
    expect(getOptionLabel('workflow_status', 'Custom State')).toBe('Custom State')
    expect(getOptionLabel('missing_dictionary', 'Custom State')).toBe('Custom State')
  })

  it('builds select options with localized labels while preserving their original values', () => {
    expect(getFieldOptionOptions('workflow_status', ['Draft', 'Submitted'])).toEqual([
      { value: 'Draft', label: '草稿' },
      { value: 'Submitted', label: '已提交' },
    ])
  })
})
