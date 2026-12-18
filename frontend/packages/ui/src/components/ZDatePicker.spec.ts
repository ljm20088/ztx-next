import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ZDatePicker from './ZDatePicker.vue'

describe('ZDatePicker', () => {
  // 场景：日期选择控件始终展示 ISO 日期并仅提交有效的纯日期字符串。
  it('输入有效 ISO 日期并同步模型', async () => {
    // Given 一个空值日期控件。
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '', ariaLabel: '采购日期' },
    })
    const dateInput = wrapper.get('input')
    const calendarTrigger = wrapper.get('button[aria-label="打开采购日期日历"]')
    // Then 日期输入框与日历触发器都使用共享焦点环。
    expect(dateInput.classes()).toContain('ztx-focus-ring')
    expect(calendarTrigger.classes()).toContain('ztx-focus-ring')
    expect(dateInput.classes()).not.toContain('focus-visible:ring-2')
    expect(calendarTrigger.classes()).not.toContain('focus-visible:ring-2')
    // When 用户输入合法日期。
    await wrapper.get('input').setValue('2026-12-16')
    // Then 控件显示统一格式并提交 ISO 日期值。
    expect(wrapper.get('input').element.getAttribute('placeholder')).toBe('YYYY-MM-DD')
    expect(wrapper.get('input').attributes('maxlength')).toBe('10')
    // When 打开日历，Then 弹层按触发器剩余可用高度限高，并在自身内部滚动。
    await wrapper.get('button[aria-label="打开采购日期日历"]').trigger('click')
    await flushPromises()
    const calendar = document.querySelector<HTMLElement>('[data-ztx-date-calendar]')
    expect(calendar).not.toBeNull()
    expect(calendar!.className).toContain('max-h-[var(--reka-popover-content-available-height)]')
    expect(calendar!.className).toContain('overflow-y-auto')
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

  // 场景：非法输入必须向表单报告校验状态，修正后清除该状态。
  it('向父表单报告日期草稿校验状态', async () => {
    // Given 一个已有有效日期的控件。
    const wrapper = mount(ZDatePicker, { props: { modelValue: '2026-12-16' } })
    // When 用户输入不存在的日期。
    await wrapper.get('input').setValue('2026-02-30')
    // Then 只报告无效状态，不覆盖原有业务模型。
    expect(wrapper.emitted('validationChange')).toContainEqual([true])
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    // When 用户修正为合法日期。
    await wrapper.get('input').setValue('2026-02-28')
    // Then 父表单收到有效状态并得到新日期。
    expect(wrapper.emitted('validationChange')).toContainEqual([false])
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-02-28'])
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
    await wrapper.get('button[aria-label="打开采购日期日历"]').trigger('click')
    await flushPromises()
    const leapDay = document.querySelector<HTMLButtonElement>('[data-date="2024-02-29"]')
    const previousMonth = document.querySelector<HTMLButtonElement>('button[aria-label="上个月"]')
    expect(leapDay).not.toBeNull()
    expect(previousMonth?.classList.contains('ztx-focus-ring')).toBe(true)
    expect(leapDay?.classList.contains('ztx-focus-ring')).toBe(true)
    expect(document.querySelector('[data-ztx-date-calendar]')?.classList.contains('shadow-[var(--ztx-shadow-popover)]')).toBe(true)
    leapDay!.click()
    await flushPromises()
    await flushPromises()
    // Then 控件提交正确的日期值并关闭日历。
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2024-02-29'])
    expect(document.querySelector('[data-ztx-date-calendar]')).toBeNull()
    wrapper.unmount()
  })

  // 场景：日历和清除操作收纳在日期输入框右侧，避免形成额外并列控件。
  it('将清除与日历入口放在日期输入框尾部', () => {
    const wrapper = mount(ZDatePicker, { props: { modelValue: '2026-12-16' } })
    const control = wrapper.get('[data-ztx-date-control]')
    const buttons = control.findAll('button')
    expect(buttons.map(button => button.attributes('aria-label'))).toEqual([
      '清除日期',
      '打开选择日期日历',
    ])
    expect(wrapper.get('input').classes()).toContain('pe-24')
    expect(control.element.contains(wrapper.get('input').element)).toBe(true)
    expect(buttons.every(button => control.element.contains(button.element))).toBe(true)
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
  // 场景：键盘日期导航不能将焦点移动到 min / max 范围之外。
  it('键盘导航遵守日期范围并支持 Enter 确认', async () => {
    // Given 只能选择 2026-12-16 到 2026-12-17 的日期控件。
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '2026-12-16', min: '2026-12-16', max: '2026-12-17' },
    })
    // When 打开日历并尝试向范围外移动。
    await wrapper.get('button[aria-expanded]').trigger('click')
    await flushPromises()
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await flushPromises()
    // Then 焦点仍停留在最小允许日期。
    expect((document.activeElement as HTMLElement).dataset.date).toBe('2026-12-16')
    // When 向范围内移动一天并确认。
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await flushPromises()
    expect((document.activeElement as HTMLElement).dataset.date).toBe('2026-12-17')
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    // Then 组件提交最大允许日期。
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-12-17'])
    wrapper.unmount()
  })

  // 场景：用户可直接跳转到指定年份和月份，而不必逐月翻页。
  it('支持月份和年份快速切换', async () => {
    // Given 一个打开后定位到 2024 年 2 月的日期控件。
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '2024-02-29', ariaLabel: '采购日期' },
    })
    // When 打开日历并展开月份 / 年份选择器。
    await wrapper.get('button[aria-label="打开采购日期日历"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-ztx-date-calendar] button[aria-label="选择月份和年份"]')!.click()
    await flushPromises()
    expect(document.querySelector('[data-ztx-month-year-picker]')).not.toBeNull()
    // When 切换到下一年并选择 3 月。
    document.querySelector<HTMLButtonElement>('button[aria-label="下一年"]')!.click()
    await flushPromises()
    const march = [...document.querySelectorAll<HTMLButtonElement>('[data-ztx-month-year-picker] button')]
      .find(button => button.textContent?.trim() === '3 月')
    expect(march).toBeDefined()
    march!.click()
    await flushPromises()
    // Then 日历定位到 2025 年 3 月，且保留原日期的日序。
    expect(document.querySelector('[data-ztx-date-calendar]')?.textContent).toContain('2025 年 3 月')
    expect(document.querySelector('[data-date="2025-03-29"]')).not.toBeNull()
    wrapper.unmount()
  })

})
