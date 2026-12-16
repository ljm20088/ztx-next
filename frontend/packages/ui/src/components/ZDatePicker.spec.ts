import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ZDatePicker from './ZDatePicker.vue'

describe('ZDatePicker', () => {
  // 场景：日期选择控件始终展示 ISO 日期并仅提交有效的纯日期字符串。
  it('输入有效 ISO 日期并同步模型', async () => {
    // Given 一个空值日期控件。
    const wrapper = mount(ZDatePicker, { props: { modelValue: '', ariaLabel: '采购日期' } })
    // When 用户输入合法日期。
    await wrapper.get('input').setValue('2026-12-16')
    // Then 控件显示统一格式并提交 ISO 日期值。
    expect(wrapper.get('input').element.getAttribute('placeholder')).toBe('YYYY-MM-DD')
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-12-16'])
    expect(wrapper.get('input').attributes('aria-invalid')).toBeUndefined()
    wrapper.unmount()
  })

  // 场景：非法日期与超出 min/max 的日期不能进入业务模型。
  it('拒绝无效日期和范围外日期', async () => {
    // Given 一个设置最小日期和最大日期的控件。
    const wrapper = mount(ZDatePicker, {
      props: { modelValue: '', min: '2026-12-01', max: '2026-12-31' },
    })
    // When 输入不存在的日历日期或范围之外的日期。
    await wrapper.get('input').setValue('2026-02-30')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    await wrapper.get('input').setValue('2027-01-01')
    // Then 范围外日期仍然不能提交。
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    wrapper.unmount()
  })

  // 场景：日历弹层由 ZTX 主题控制，且可以选择日期。
  it('打开主题化日历并选择日期', async () => {
    // Given 一个定位到 2024 年 2 月的日期控件。
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '2024-02-01', ariaLabel: '采购日期' },
    })
    // When 打开日历并选择闰日。
    await wrapper.get('button[aria-label="采购日期日历"]').trigger('click')
    await flushPromises()
    const leapDay = document.querySelector<HTMLButtonElement>('[data-date="2024-02-29"]')
    expect(leapDay).not.toBeNull()
    expect(document.querySelector('[data-ztx-date-calendar]')?.classList.contains('shadow-[var(--ztx-shadow-popover)]')).toBe(true)
    await leapDay!.trigger('click')
    await flushPromises()
    // Then 控件提交正确的日期值并关闭日历。
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2024-02-29'])
    expect(document.querySelector('[data-ztx-date-calendar]')).toBeNull()
    wrapper.unmount()
  })

  // 场景：必填日期被清空后应继续呈现错误状态，不能静默清除必填约束。
  it('清空必填日期后仍标记无效', async () => {
    // Given 一个已填写且必填的日期控件。
    const wrapper = mount(ZDatePicker, { props: { modelValue: '2026-12-16', required: true } })
    // When 用户清除日期。
    await wrapper.get('button[aria-label="清除日期"]').trigger('click')
    // Then 模型为空值且输入保留必填错误状态。
    expect(wrapper.emitted('update:modelValue')).toContainEqual([''])
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
  })

  // 场景：禁用日期控件时，输入与日历触发器均不可操作。
  it('统一禁用输入和日历操作', () => {
    // Given 一个禁用的日期控件。
    const wrapper = mount(ZDatePicker, { props: { modelValue: '2026-12-16', disabled: true } })
    // Then 输入框和日历按钮均处于禁用状态。
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-expanded]').attributes('disabled')).toBeDefined()
  })
})
