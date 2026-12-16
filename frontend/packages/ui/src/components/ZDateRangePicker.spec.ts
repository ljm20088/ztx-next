import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZDateRangePicker from './ZDateRangePicker.vue'

describe('ZDateRangePicker', () => {
  // 场景：只有开始和结束日期构成有效闭区间时才更新模型。
  it('支持自定义日期区间并保持开始日期不晚于结束日期', async () => {
    // Given 一个空的日期范围。
    const wrapper = mount(ZDateRangePicker, { props: { modelValue: { start: '', end: '' } } })
    // When 分别选择开始日期和结束日期。
    const inputs = wrapper.findAll('input')
    await inputs[0].setValue('2026-12-01')
    await inputs[1].setValue('2026-12-16')
    // Then 区间模型以 ISO 纯日期字符串保存。
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual({
      start: '2026-12-01',
      end: '2026-12-16',
    })
    wrapper.unmount()
  })

  // 场景：结束日期早于开始日期时不得提交错误区间。
  it('拒绝结束日期早于开始日期', async () => {
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-16', end: '' } },
    })
    await wrapper.findAll('input')[1].setValue('2026-12-01')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  })
})
