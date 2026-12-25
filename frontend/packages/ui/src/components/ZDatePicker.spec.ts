import { describe, expect, it, vi } from 'vitest'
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
    // Then 日期输入框使用柔和边框 / 阴影焦点样式，且不再显示独立日历按钮。
    expect(dateInput.classes()).toContain('ztx-control-focus')
    expect(dateInput.classes()).toContain('transition-[border-color,box-shadow]')
    expect(wrapper.find('button[aria-label^="打开"]').exists()).toBe(false)
    // When 用户输入合法日期。
    await wrapper.get('input').setValue('2026-12-16')
    // Then 控件显示统一格式并提交 ISO 日期值。
    expect(wrapper.get('input').element.getAttribute('placeholder')).toBe('')
    expect(wrapper.get('input').attributes('inputmode')).toBe('numeric')
    expect(wrapper.get('input').attributes('maxlength')).toBe('10')
    // When 日期输入框获得焦点，Then 日历自动打开且焦点仍在输入框，可继续键入日期。
    await dateInput.trigger('focus')
    await flushPromises()
    expect(dateInput.element).toBe(document.activeElement)
    const calendar = document.querySelector<HTMLElement>('[data-ztx-date-calendar]')
    expect(calendar).not.toBeNull()
    expect(calendar!.className).toContain('max-h-[var(--reka-popover-content-available-height)]')
    expect(calendar!.className).toContain('overflow-y-auto')
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-12-16'])
    expect(wrapper.get('input').attributes('aria-invalid')).toBeUndefined()
    wrapper.unmount()
  })

  // 场景：Pad 数字键盘无需输入连字符，也能录入并提交标准 ISO 日期。
  it('将八位数字日期自动格式化为 ISO 日期', async () => {
    const wrapper = mount(ZDatePicker, { props: { modelValue: '' } })
    // Given 日期输入框使用数字键盘且默认没有冗余格式占位文字。
    const input = wrapper.get('input')
    expect(input.attributes('placeholder')).toBe('')
    expect(input.attributes('inputmode')).toBe('numeric')
    // When 用户输入 YYYYMMDD 八位数字。
    await input.setValue('20261218')
    // Then 显示并提交标准 YYYY-MM-DD。
    expect((input.element as HTMLInputElement).value).toBe('2026-12-18')
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-12-18'])
    wrapper.unmount()
  })

  // 场景：用户输入只有一位月或日的日期后，离开输入框时自动补齐格式。
  it('失焦时将简写日期补齐为标准 ISO 日期', async () => {
    // Given 日期控件允许用户输入 2026-7-9 这样的简写日期。
    const wrapper = mount(ZDatePicker, {
      props: { modelValue: '', ariaLabel: '采购日期' },
    })
    const input = wrapper.get('input')

    // When 用户输入日期并按 Tab 离开输入框。
    await input.setValue('2026-7-9')
    await input.trigger('blur')

    // Then 输入框和业务模型均得到 YYYY-MM-DD 格式。
    expect((input.element as HTMLInputElement).value).toBe('2026-07-09')
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-07-09'])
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
    await wrapper.get('input').trigger('focus')
    await flushPromises()
    const leapDay = document.querySelector<HTMLButtonElement>('[data-date="2024-02-29"]')
    const selectedDay = document.querySelector<HTMLButtonElement>('[data-date="2024-02-01"]')
    const previousMonth = document.querySelector<HTMLButtonElement>('button[aria-label="上个月"]')
    expect(selectedDay?.getAttribute('aria-pressed')).toBe('true')
    expect(selectedDay?.classList.contains('bg-ztx-primary/25')).toBe(true)
    expect(selectedDay?.classList.contains('bg-ztx-primary/25')).toBe(true)
    expect(selectedDay?.classList.contains('bg-ztx-primary')).toBe(false)
    expect(selectedDay?.classList.contains('text-ztx-on-primary')).toBe(false)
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

  // 场景：日期日历由输入框焦点触发，清除操作复用统一悬停按钮。
  it('仅保留统一清除操作，日期日历由输入框焦点触发', () => {
    const wrapper = mount(ZDatePicker, { props: { modelValue: '2026-12-16' } })
    const control = wrapper.get('[data-ztx-date-control]')
    const buttons = control.findAll('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.attributes('aria-label')).toBe('清除日期')
    expect(buttons[0]!.attributes('tabindex')).toBe('-1')
    expect(buttons[0]!.classes()).toContain('ztx-control-clear')
    expect(buttons[0]!.classes()).toContain('group-hover:opacity-100')
    expect(wrapper.get('input').classes()).toContain('pe-10')
    expect(control.find('button[aria-label^="打开"]').exists()).toBe(false)
    expect(control.element.contains(wrapper.get('input').element)).toBe(true)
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

  // 场景：禁用日期控件时不应渲染清除和日历装饰入口。
  it('禁用时隐藏所有日期操作图标', () => {
    // Given 一个禁用且已有日期值的控件。
    const wrapper = mount(ZDatePicker, { props: { modelValue: '2026-12-16', disabled: true } })
    // Then 输入框禁用，且不显示清除按钮或独立日历按钮。
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('button')).toHaveLength(0)
  })
  // 场景：键盘日期导航不能将焦点移动到 min / max 范围之外。
  it('键盘导航遵守日期范围并支持 Enter 确认', async () => {
    // Given 只能选择 2026-12-16 到 2026-12-17 的日期控件。
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '2026-12-16', min: '2026-12-16', max: '2026-12-17' },
    })
    // When 使用 Alt + ↓ 打开日历并将焦点移入日期网格，再尝试向范围外移动。
    await wrapper.get('input').trigger('keydown', { key: 'ArrowDown', altKey: true })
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

  // 场景：clearable=false 时，输入框尾部和日历弹层均不提供清除入口。
  it('关闭 clearable 后不显示重复清除操作', async () => {
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '2026-12-16', clearable: false, ariaLabel: '采购日期' },
    })
    // Given 日期控件关闭独立清除操作。
    expect(wrapper.find('button[aria-label="清除日期"]').exists()).toBe(false)
    expect(wrapper.get('input').classes()).toContain('pe-2.5')
    // When 打开日历。
    await wrapper.get('input').trigger('focus')
    await flushPromises()
    // Then 日历内也没有第二个清除入口，只保留今天快捷操作。
    expect(document.querySelector('[data-ztx-date-calendar]')?.textContent).not.toContain('清除')
    expect(document.querySelector('[data-ztx-date-calendar] button')?.textContent).not.toContain('清除')
    wrapper.unmount()
  })

  // 场景：月份和年份快速切换均遵守 min / max，且键盘焦点始终落在可选日期。
  it('月份和年份导航遵守日期边界并聚焦最近有效日期', async () => {
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: {
        modelValue: '2026-12-16',
        min: '2026-12-16',
        max: '2027-01-10',
        ariaLabel: '采购日期',
      },
    })
    // Given 日期范围跨越 2026 年 12 月与 2027 年 1 月。
    await wrapper.get('input').trigger('focus')
    await flushPromises()
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="上个月"]')?.disabled).toBe(true)
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="下个月"]')?.disabled).toBe(false)
    // When 打开年月选择器并切换到 2027 年。
    document.querySelector<HTMLButtonElement>('button[aria-label="选择月份和年份"]')!.click()
    await flushPromises()
    const nextYear = document.querySelector<HTMLButtonElement>('button[aria-label="下一年"]')!
    expect(nextYear.disabled).toBe(false)
    nextYear.click()
    await flushPromises()
    // Then 年份切换定位到范围内最后可选月份，禁用范围外月份。
    expect(document.querySelector('[data-ztx-month-year-picker]')?.textContent).toContain('2027 年')
    const january = [...document.querySelectorAll<HTMLButtonElement>('[data-ztx-month-year-picker] button')]
      .find(button => button.textContent?.trim() === '1 月')
    const february = [...document.querySelectorAll<HTMLButtonElement>('[data-ztx-month-year-picker] button')]
      .find(button => button.textContent?.trim() === '2 月')
    expect(january?.disabled).toBe(false)
    expect(february?.disabled).toBe(true)
    // When 选择 2027 年 1 月。
    january!.click()
    await flushPromises()
    // Then 焦点自动落到范围内最近有效日期 2027-01-10。
    const activeCell = document.querySelector<HTMLButtonElement>('[data-date][tabindex="0"]')
    expect(activeCell?.dataset.date).toBe('2027-01-10')
    expect(activeCell?.disabled).toBe(false)
    expect(document.activeElement).toBe(activeCell)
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
    await wrapper.get('input').trigger('focus')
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
    const activeCell = document.querySelector<HTMLButtonElement>('[data-date][tabindex="0"]')
    // Then 真实激活日期和 DOM 焦点均保持 29 日，不能只用“日期格存在”作为假阳性断言。
    expect(activeCell?.dataset.date).toBe('2025-03-29')
    expect(document.activeElement).toBe(activeCell)
    wrapper.unmount()
  })

  // 场景：页面跨越本地午夜后重新打开日历，今天快捷操作必须使用新日期。
  it('重新打开日历时刷新本地今天', async () => {
    vi.setSystemTime(new Date(2026, 11, 18, 23, 59))
    const wrapper = mount(ZDatePicker, {
      attachTo: document.body,
      props: { modelValue: '', ariaLabel: '采购日期' },
    })
    // Given 组件在 12 月 18 日创建，但用户在次日重新打开日历。
    vi.setSystemTime(new Date(2026, 11, 19, 0, 1))
    await wrapper.get('input').trigger('focus')
    await flushPromises()
    // When 选择今天。
    const todayButton = [...document.querySelectorAll<HTMLButtonElement>('[data-ztx-date-calendar] button')]
      .find(button => button.textContent?.trim() === '今天')
    expect(todayButton).toBeDefined()
    todayButton!.click()
    // Then 提交 12 月 19 日，不使用组件创建时缓存的旧日期。
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['2026-12-19'])
    wrapper.unmount()
    vi.useRealTimers()
  })


})
