import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ZLinkSelect } from '@ztx/ui'

afterEach(() => { document.body.innerHTML = '' })

describe('ZLinkSelect', () => {
  // 场景：用户输入关键词并选择关联项时，控件应返回稳定 ID 而非显示文本。
  it('搜索并选择关联记录', async () => {
    const wrapper = mount(ZLinkSelect, {
      props: {
        modelValue: '',
        options: [{ id: 'supplier-1', label: '供应商甲', description: 'SUP-001' }],
      },
      attrs: { 'aria-label': '供应商' },
    })
    await wrapper.find('input').setValue('供应商')
    expect(wrapper.emitted('search')?.[0]).toEqual(['供应商'])
    expect(wrapper.get('input').classes()).toContain('ztx-control-focus')
    expect(wrapper.get('input').classes()).toContain('transition-[border-color,box-shadow]')
    await wrapper.get('input').trigger('focus')
    const clearButton = wrapper.get('button[aria-label="清除关联"]')
    expect(clearButton.classes()).toContain('ztx-control-clear')
    expect(clearButton.classes()).toContain('group-hover:opacity-100')
    expect(clearButton.classes()).toContain('group-focus-within:opacity-100')
    const option = document.body.querySelector('[role="option"]')
    expect(option).not.toBeNull()
    expect(option?.classList.contains('focus-visible:outline-none')).toBe(true)
    option?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    option?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['supplier-1'])
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({ label: '供应商甲' })
  })

  // 场景：只读关联字段不显示清除入口，编辑字段复用统一的悬停清除按钮。
  it('禁用时隐藏清除按钮，启用时使用统一清除行为', async () => {
    // Given 一个已有选中值的禁用关联字段。
    const disabled = mount(ZLinkSelect, {
      props: { modelValue: 'supplier-1', displayValue: '供应商甲', disabled: true },
    })

    // Then 只读态不渲染清除按钮。
    expect(disabled.find('button[aria-label="清除关联"]').exists()).toBe(false)
    disabled.unmount()

    // Given 同一关联字段处于编辑状态。
    const editable = mount(ZLinkSelect, {
      props: { modelValue: 'supplier-1', displayValue: '供应商甲' },
    })
    const clearButton = editable.get('button[aria-label="清除关联"]')

    // When 查看清除入口并点击清除。
    expect(clearButton.classes()).toContain('ztx-control-clear')
    expect(clearButton.classes()).toContain('group-hover:opacity-100')
    await clearButton.trigger('click')

    // Then 复用统一按钮样式并将关联值清空。
    expect(editable.emitted('update:modelValue')).toContainEqual([''])
    expect(editable.emitted('search')).toContainEqual([''])
    editable.unmount()
  })

  // 场景：关联候选列表嵌套在筛选 Popover 中时，Escape 先关闭最内层列表。
  it('关闭候选列表时阻止 Escape 传播到父级浮层', async () => {
    // Given 一个已打开关联候选列表的 ZLinkSelect，外层存在键盘监听。
    const wrapper = mount(ZLinkSelect, {
      props: { options: [{ id: 'supplier-1', label: '供应商甲' }] },
    })
    const parent = document.createElement('div')
    let parentReceivedEscape = false
    parent.addEventListener('keydown', () => { parentReceivedEscape = true })
    parent.appendChild(wrapper.element)
    const input = wrapper.get('input')
    await input.trigger('focus')
    expect(input.attributes('aria-expanded')).toBe('true')

    // When 用户按下 Escape。
    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await wrapper.vm.$nextTick()

    // Then 子级候选列表关闭，事件不再传播到父级 Popover。
    expect(input.attributes('aria-expanded')).toBe('false')
    expect(parentReceivedEscape).toBe(false)
    parent.remove()
    wrapper.unmount()
  })

  // 场景：输入框靠近视口底部时，候选列表应翻转到上方并限制在视口内。
  it('在视口边缘自动调整候选列表位置和尺寸', async () => {
    // Given 一个靠近视口右下角的关联输入框。
    const wrapper = mount(ZLinkSelect, {
      props: { options: [{ id: 'supplier-1', label: '供应商甲' }] },
    })
    const input = wrapper.get('input')
    const originalHeight = window.innerHeight
    const originalWidth = window.innerWidth
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 })
    vi.spyOn(input.element, 'getBoundingClientRect').mockReturnValue({
      x: 700, y: 540, top: 540, right: 940, bottom: 572, left: 700,
      width: 240, height: 32, toJSON: () => ({}),
    } as DOMRect)

    try {
      // When 输入框获得焦点并打开候选列表。
      await input.trigger('focus')
      await wrapper.vm.$nextTick()
      const list = document.body.querySelector<HTMLElement>('[role="listbox"]')
      expect(list).not.toBeNull()

      // Then 候选列表翻转到输入框上方，且左右与上下边界均不超出视口。
      const left = Number.parseFloat(list!.style.left)
      const top = Number.parseFloat(list!.style.top)
      const width = Number.parseFloat(list!.style.width)
      const height = Number.parseFloat(list!.style.maxHeight)
      expect(top).toBeLessThan(540)
      expect(top + height).toBeLessThanOrEqual(592)
      expect(left).toBeGreaterThanOrEqual(8)
      expect(left + width).toBeLessThanOrEqual(792)
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
      wrapper.unmount()
    }
  })

  // 场景：无效关联字段聚焦时必须保留错误语义。
  it('无效状态聚焦时仍使用错误焦点反馈', () => {
    // Given 一个校验失败的关联字段。
    const wrapper = mount(ZLinkSelect, { props: { invalid: true } })

    // When 字段获得焦点。
    // Then aria-invalid 与错误专用焦点样式保持一致。
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('input').classes()).not.toContain('ztx-focus-ring')
    expect(wrapper.get('input').classes()).toContain('border-ztx-danger')
    expect(wrapper.get('input').classes()).not.toContain('focus:border-ztx-danger')
    expect(wrapper.get('input').classes()).not.toContain('focus:ring-ztx-danger/15')
    expect(wrapper.get('input').classes()).not.toContain('focus-visible:ring-2')
  })

  // 场景：键盘导航应能够聚焦并确认关联选项。
  it('支持方向键和回车选择', async () => {
    const wrapper = mount(ZLinkSelect, {
      props: { options: [{ id: 'one', label: '选项一' }, { id: 'two', label: '选项二' }] },
    })
    const input = wrapper.find('input')
    await input.trigger('focus')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['two'])
  })
})
