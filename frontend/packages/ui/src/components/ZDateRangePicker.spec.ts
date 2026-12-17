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

  // 场景：日期区间任一端输入非法日期时，必须向筛选面板报告无效状态。
  it('向父级报告区间端点的非法日期并在修正后恢复', async () => {
    // Given 一个已有有效开始日期的区间控件。
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-01', end: '2026-12-16' } },
    })
    // When 用户将结束日期改为不存在的日期。
    await wrapper.findAll('input')[1].setValue('2026-02-30')
    // Then 父级收到无效状态，且原有效区间不会被非法输入覆盖。
    expect(wrapper.emitted('validationChange')).toContainEqual([true])
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    // When 用户修正结束日期。
    await wrapper.findAll('input')[1].setValue('2026-12-20')
    // Then 父级收到恢复状态并获得新的有效区间。
    expect(wrapper.emitted('validationChange')?.at(-1)).toEqual([false])
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual({
      start: '2026-12-01',
      end: '2026-12-20',
    })
    wrapper.unmount()
  })

  // 场景：结束日期早于开始日期时，区间必须保持无效且不得提交。
  it('将开始日期之后的结束日期标记为无效，修正后才提交', async () => {
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-16', end: '2026-12-20' } },
    })
    await wrapper.findAll('input')[1].setValue('2026-12-01')
    expect(wrapper.emitted('validationChange')).toContainEqual([true])
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    await wrapper.findAll('input')[1].setValue('2026-12-18')
    expect(wrapper.emitted('validationChange')?.at(-1)).toEqual([false])
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual({
      start: '2026-12-16',
      end: '2026-12-18',
    })
    wrapper.unmount()
  })


  // 场景：父级重置或切换日期区间后，不得残留旧端点的非法状态。
  it('外部更新有效区间时清除旧草稿校验状态', async () => {
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-01', end: '2026-12-16' } },
    })
    // Given 用户在结束日期输入非法值，区间进入无效状态。
    await wrapper.findAll('input')[1].setValue('2026-02-30')
    expect(wrapper.emitted('validationChange')).toContainEqual([true])
    // When 父级加载或重置为另一组有效日期。
    await wrapper.setProps({ modelValue: { start: '2027-01-01', end: '2027-01-31' } })
    // Then 新区间有效，旧草稿错误不再阻止筛选。
    expect(wrapper.emitted('validationChange')?.at(-1)).toEqual([false])
    expect((wrapper.findAll('input')[0].element as HTMLInputElement).value).toBe('2027-01-01')
    expect((wrapper.findAll('input')[1].element as HTMLInputElement).value).toBe('2027-01-31')
    wrapper.unmount()
  })

})
