import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZDateRangePicker from './ZDateRangePicker.vue'

describe('ZDateRangePicker', () => {
  // 场景：区间默认不为两个端点各自增加清除图标，避免筛选面板中的输入空间被压缩。
  it('默认隐藏两个端点的独立清除按钮', () => {
    // Given 一个两端均有日期的区间控件。
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-01', end: '2026-12-16' } },
    })
    // Then 开始与结束日期均不额外渲染清除按钮。
    expect(wrapper.findAll('button[aria-label="清除日期"]')).toHaveLength(0)
    wrapper.unmount()
  })

  // 场景：独立使用日期区间时，调用方仍可显式启用端点清除按钮。
  it('允许调用方显式启用端点清除按钮', () => {
    const wrapper = mount(ZDateRangePicker, {
      props: {
        modelValue: { start: '2026-12-01', end: '2026-12-16' },
        clearable: true,
      },
    })
    expect(wrapper.findAll('button[aria-label="清除日期"]')).toHaveLength(2)
    wrapper.unmount()
  })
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

  // 场景：某一端点输入非法日期时，只将该端点标记为错误。
  it('仅标记包含非法草稿的日期端点', async () => {
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-01', end: '2026-12-16' } },
    })
    // Given 用户将结束日期输入为非法日期。
    const [startInput, endInput] = wrapper.findAll('input')
    await endInput.setValue('2026-02-30')
    // Then 结束日期显示错误，未修改的开始日期保持正常状态。
    expect(startInput.attributes('aria-invalid')).toBeUndefined()
    expect(endInput.attributes('aria-invalid')).toBe('true')
    wrapper.unmount()
  })

  // 场景：必填区间在任一端点为空时，父级和输入框均收到必填错误状态。
  it('必填区间的空端点立即报告无效', () => {
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '', end: '' }, required: true },
    })
    expect(wrapper.emitted('validationChange')?.at(-1)).toEqual([true])
    for (const input of wrapper.findAll('input')) {
      expect(input.attributes('aria-invalid')).toBe('true')
    }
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


  // 场景：更新另一个端点并经父级 v-model 回写时，保留当前端点的非法草稿校验状态。
  it('父级更新另一端点时保留未变化端点的校验错误', async () => {
    const wrapper = mount(ZDateRangePicker, {
      props: { modelValue: { start: '2026-12-01', end: '2026-12-16' } },
    })
    // Given 结束日期输入非法草稿，区间应处于无效状态。
    await wrapper.findAll('input')[1].setValue('2026-02-30')
    expect(wrapper.emitted('validationChange')?.at(-1)).toEqual([true])
    // When 用户修改开始日期，父级收到并回写新的有效开始日期。
    await wrapper.findAll('input')[0].setValue('2026-12-02')
    await wrapper.setProps({ modelValue: { start: '2026-12-02', end: '2026-12-16' } })
    // Then 结束日期的非法草稿继续阻止父级提交区间。
    expect(wrapper.emitted('validationChange')?.at(-1)).toEqual([true])
    expect((wrapper.findAll('input')[1].element as HTMLInputElement).value).toBe('2026-02-30')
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
