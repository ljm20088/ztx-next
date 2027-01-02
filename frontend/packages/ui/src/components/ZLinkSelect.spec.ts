import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ZLinkSelect } from '@ztx/ui'

afterEach(() => { document.body.innerHTML = '' })

describe('ZLinkSelect', () => {
  // 场景：带业务编号的关联字段应合并显示编号和名称，并在宽度不足时优先压缩编号。
  it('合并显示关联编号和名称并优先压缩编号', async () => {
    // Given 一个已选中的供应商关联字段。
    const wrapper = mount(ZLinkSelect, {
      props: {
        modelValue: 'supplier-1',
        displayValue: '杭州精密机械有限公司',
        identifierValue: 'SUP-001',
      },
    })

    // Then 未编辑时按“编号|名称”合并显示，编号区域允许优先收缩。
    const composite = wrapper.get('[data-testid="link-select-composite-display"]')
    expect(composite.text().replace(/\s+/g, '')).toBe('SUP-001|杭州精密机械有限公司')
    expect(wrapper.get('[data-testid="link-select-identifier"]').classes()).toContain('link-select-identifier')
    expect(wrapper.get('[data-testid="link-select-label"]').classes()).toContain('link-select-label')
    expect(composite.classes()).toContain('select-text')
    expect(composite.classes()).not.toContain('pointer-events-none')
    expect(wrapper.get('input').classes()).toContain('has-composite-display')
    expect(wrapper.get('input').classes()).not.toContain('opacity-0')

    // When 用户聚焦关联字段开始编辑。
    await wrapper.get('input').trigger('focus')

    // Then 组合展示让位给搜索输入；失去焦点后恢复组合展示。
    expect(wrapper.find('[data-testid="link-select-composite-display"]').exists()).toBe(false)
    await wrapper.get('input').trigger('blur')
    expect(wrapper.get('[data-testid="link-select-composite-display"]').text().replace(/\s+/g, '')).toBe('SUP-001|杭州精密机械有限公司')
    wrapper.unmount()
  })

  // 场景：只读关联字段渲染为可选中文字的原生链接。
  it('只读关联字段支持选中文字且保留原生链接语义', async () => {
    // Given 一个指向供应商档案的只读关联字段。
    const wrapper = mount(ZLinkSelect, {
      props: {
        modelValue: 'supplier-1',
        displayValue: '杭州精密机械有限公司',
        identifierValue: 'SUP-001',
        readonly: true,
        href: '/developer/documents/Supplier/supplier-1',
      },
    })
    const link = wrapper.get('a')

    // When 用户点击供应商链接。
    await link.trigger('click')

    // Then 只有文字是原生链接，外层只读显示区保持普通光标。
    const display = wrapper.get('.ztx-form-readonly-value')
    const text = link.get('[data-testid="link-select-readonly-text"]')
    expect(link.attributes('href')).toBe('/developer/documents/Supplier/supplier-1')
    expect(link.attributes('title')).toBe('杭州精密机械有限公司')
    expect(link.text()).toBe('杭州精密机械有限公司')
    expect(link.attributes('draggable')).toBe('false')
    expect(link.classes()).toContain('hover:underline')
    expect(link.classes()).toContain('select-text')
    expect(link.classes()).toContain('cursor-pointer')
    expect(text.classes()).toContain('cursor-pointer')
    expect(display.classes()).toContain('cursor-default')
    expect(display.element.tagName).toBe('DIV')
    expect(link.element.parentElement).toBe(display.element)
    expect(link.get('[data-testid="link-select-readonly-text"]').text()).toBe('杭州精密机械有限公司')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="清除关联"]').exists()).toBe(false)
    expect(wrapper.emitted('activate')).toHaveLength(1)
    wrapper.unmount()
  })

  
  // 场景：只读且没有可跳转目标的关联字段仍以静态文字呈现。
  it('只读关联字段无目标时显示可复制文本而不渲染输入框', () => {
    // Given 一个没有可跳转目标的只读关联值。
    const wrapper = mount(ZLinkSelect, {
      props: { modelValue: 'supplier-1', displayValue: '供应商甲', readonly: true },
      attrs: { 'aria-label': '供应商' },
    })

    // When 查看关联字段。
    const value = wrapper.get('[data-testid="link-select-readonly-value"]')

    // Then 显示普通只读文字，不保留输入框或禁用图标语义。
    expect(value.text()).toBe('供应商甲')
    expect(value.attributes('role')).toBe('textbox')
    expect(value.attributes('aria-readonly')).toBe('true')
    expect(value.classes()).toContain('select-text')
    expect(value.classes()).toContain('cursor-default')
    expect(wrapper.find('input').exists()).toBe(false)
    wrapper.unmount()
  })

  // 场景：启用业务编号显示时，关联候选项按编号|名称排列。
  it('关联候选项按编号和名称组合展示', async () => {
    // Given 一个启用业务编号显示并有匹配项的关联字段。
    const wrapper = mount(ZLinkSelect, {
      props: {
        identifierValue: '',
        options: [{ id: 'supplier-1', label: '杭州精密机械有限公司', description: 'SUP-001' }],
      },
    })

    // When 用户聚焦字段打开候选项。
    await wrapper.get('input').trigger('focus')
    await wrapper.vm.$nextTick()

    // Then 候选项也按“编号|名称”显示。
    expect(document.body.querySelector('[role="option"]')?.textContent?.replace(/\s+/g, '')).toBe('SUP-001|杭州精密机械有限公司')
    expect(document.body.querySelector('[role="option"]')?.getAttribute('aria-label')).toBe('SUP-001|杭州精密机械有限公司')
    wrapper.unmount()
  })

  // 场景：Metadata 隐藏辅助说明时，关联候选项只显示供应商名称。
  it('按 Metadata 隐藏关联候选项的辅助说明', async () => {
    // Given 候选项含供应商名称及业务编号，Metadata 禁止展示辅助说明。
    const wrapper = mount(ZLinkSelect, {
      props: {
        showOptionDescription: false,
        options: [{ id: 'supplier-1', label: '杭州精密机械有限公司', description: 'SUP-001' }],
      },
    })

    // When 用户打开关联候选项。
    await wrapper.get('input').trigger('focus')
    await wrapper.vm.$nextTick()

    // Then 候选项只显示供应商名称，编号不会出现在可见文本中。
    const option = document.body.querySelector('[role="option"]')
    expect(option?.textContent?.trim()).toBe('杭州精密机械有限公司')
    expect(option?.textContent).not.toContain('SUP-001')
    wrapper.unmount()
  })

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
    expect(clearButton.classes()).toContain('focus-visible:opacity-100')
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
  // 场景：目标档案启用快速创建时，候选下拉提供新建入口；未启用时不展示。
  it('按 quickEntry 属性显示新建档案入口并触发事件', async () => {
    // Given 一个启用 Quick Entry 的关联字段。
    const enabled = mount(ZLinkSelect, { props: { quickEntry: true } })
    await enabled.get('input').trigger('focus')
    await enabled.vm.$nextTick()

    // When 用户点击新建档案入口。
    const createButton = document.body.querySelector('[data-testid="link-select-quick-entry"]') as HTMLButtonElement
    expect(createButton).not.toBeNull()
    createButton.click()
    await enabled.vm.$nextTick()

    // Then 控件关闭候选列表并发出快速创建事件。
    expect(enabled.emitted('quick-entry')).toHaveLength(1)
    expect(document.body.querySelector('[role="listbox"]')).toBeNull()
    enabled.unmount()

    // Given 一个未启用 Quick Entry 的关联字段。
    const disabled = mount(ZLinkSelect)
    await disabled.get('input').trigger('focus')
    await disabled.vm.$nextTick()

    // Then 不显示新建入口。
    expect(document.body.querySelector('[data-testid="link-select-quick-entry"]')).toBeNull()
    disabled.unmount()
  })

  // 场景：用户需要跨页或按更多字段查找关联档案时，可从候选下拉进入通用高级搜索。
  it('从关联候选下拉触发高级搜索并关闭候选列表', async () => {
    // Given 一个可搜索的关联字段。
    const wrapper = mount(ZLinkSelect, {
      props: {
        options: [{ id: 'supplier-1', label: '杭州精密机械有限公司' }],
      },
    })

    // When 用户打开候选项并选择高级搜索。
    await wrapper.get('input').trigger('focus')
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[data-testid="link-select-advanced-search"]')).not.toBeNull()
    ;(document.body.querySelector('[data-testid="link-select-advanced-search"]') as HTMLButtonElement).click()
    await wrapper.vm.$nextTick()

    // Then 控件发出高级搜索事件且候选浮层关闭。
    expect(wrapper.emitted('advanced-search')).toHaveLength(1)
    expect(document.body.querySelector('[role="listbox"]')).toBeNull()
    wrapper.unmount()
  })

})
