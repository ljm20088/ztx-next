import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ZSelect from './ZSelect.vue'

describe('ZSelect', () => {
  // 场景：统一选择器应展示当前值，并使用 ZTX 控件视觉与可访问名称。
  it('呈现选项值和统一控件状态', () => {
    // Given 一个具有两个选项的选择器。
    const wrapper = mount(ZSelect, {
      props: {
        modelValue: 'supplier',
        ariaLabel: '搜索字段范围',
        options: [
          { value: '__all__', label: '全部字段' },
          { value: 'supplier', label: '供应商' },
        ],
      },
    })
    // When 用户查看选择器。
    const trigger = wrapper.get('button[aria-label="搜索字段范围"]')
    // Then 当前选项可见，且使用统一的边框、焦点和按下状态。
    expect(trigger.text()).toContain('供应商')
    expect(trigger.classes()).toContain('border-ztx-border-strong')
    expect(trigger.classes()).toContain('ztx-control-focus')
    expect(trigger.classes()).not.toContain('ztx-focus-ring')
    expect(trigger.classes()).toContain('active:bg-ztx-surface-soft')
    wrapper.unmount()
  })

  // 场景：主题化选择器必须保留字段 ID、表单名称、必填、禁用与错误关联语义。
  it('保留原生表单字段契约与可访问属性', async () => {
    // Given 一个带名称、必填和错误关联的主题化选择器。
    const wrapper = mount(ZSelect, {
      props: {
        id: 'doc-status',
        name: 'status',
        modelValue: 'Draft',
        required: true,
        invalid: true,
        ariaLabel: '单据状态',
        ariaDescribedby: 'doc-status-error',
        options: [{ value: 'Draft', label: '草稿' }, { value: 'Submitted', label: '已提交' }],
      },
    })
    const trigger = wrapper.get('button[aria-label="单据状态"]')
    await flushPromises()
    const formValue = wrapper.get('select[name="status"]')

    // When 读取可访问触发器和随表单提交的原始字段值。
    // Then ID、required、invalid、错误说明和表单值都保持原始字段语义。
    expect(trigger.attributes('id')).toBe('doc-status')
    expect(trigger.attributes('aria-required')).toBe('true')
    expect(trigger.attributes('aria-invalid')).toBe('true')
    expect(trigger.attributes('aria-describedby')).toBe('doc-status-error')
    expect(trigger.classes()).toContain('border-ztx-danger')
    expect((formValue.element as HTMLSelectElement).value).toBe('Draft')
    expect((formValue.element as HTMLSelectElement).required).toBe(true)
    expect((formValue.element as HTMLSelectElement).disabled).toBe(false)
    wrapper.unmount()
  })


  // 场景：查看状态下的选择字段应显示为可选中文本，而不是禁用的下拉按钮。
  it('只读选择值支持鼠标选中与复制', () => {
    // Given 一个具有当前选项值的只读选择器。
    const wrapper = mount(ZSelect, {
      props: {
        name: 'status',
        modelValue: 'Draft',
        readonly: true,
        ariaLabel: '单据状态',
        options: [{ value: 'Draft', label: '未审核' }, { value: 'Open', label: '打开' }],
      },
      attrs: { 'data-testid': 'readonly-select-status' },
    })

    // When 用户查看只读选择值。
    const value = wrapper.get('[data-testid="readonly-select-status"]')

    // Then 显示本地化选项文字，不渲染禁用按钮，并允许选择文本。
    expect(value.text()).toBe('未审核')
    expect(value.attributes('role')).toBe('textbox')
    expect(value.attributes('aria-readonly')).toBe('true')
    expect(value.classes()).toContain('select-text')
    expect(value.classes()).toContain('cursor-default')
    expect(wrapper.find('button').exists()).toBe(false)
    expect((wrapper.get('select[name="status"]').element as HTMLSelectElement).value).toBe('Draft')
    expect((wrapper.get('select[name="status"]').element as HTMLSelectElement).disabled).toBe(true)
    wrapper.unmount()
  })


  // 场景：只读明细选择字段仍需把键盘事件交给数据网格导航。
  it('只读选择值转发明细表键盘导航事件', async () => {
    // Given 一个带网格定位的只读选择器。
    const onKeydown = vi.fn()
    const wrapper = mount(ZSelect, {
      props: {
        readonly: true,
        ariaLabel: '明细状态',
        options: [{ value: 'Draft', label: '未审核' }],
      },
      attrs: { 'data-grid-cell': 'items-0-2', onKeydown },
    })

    // When 用户在只读选择值上按 Enter。
    await wrapper.get('[role="textbox"]').trigger('keydown', { key: 'Enter' })

    // Then 事件仍传递到 FormView 的明细行导航处理器。
    expect(onKeydown).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  // 场景：禁用选择器不得向所属表单提交该字段。
  it('禁用状态同步到触发器和原生表单字段', () => {
    // Given 一个已禁用的命名选择器。
    const wrapper = mount(ZSelect, {
      props: {
        name: 'status',
        modelValue: 'Draft',
        disabled: true,
        ariaLabel: '单据状态',
        options: [{ value: 'Draft', label: '草稿' }],
      },
    })

    // When 读取交互控件和原生隐藏表单字段。
    const trigger = wrapper.get('button[aria-label="单据状态"]')
    const formValue = wrapper.get('select[name="status"]')

    // Then 触发器不可操作，隐藏字段也不参与表单提交。
    expect(trigger.attributes('disabled')).toBeDefined()
    expect((formValue.element as HTMLSelectElement).disabled).toBe(true)
    // Then 只读选择器不保留下拉箭头，避免暗示字段仍可展开。
    expect(trigger.find('svg').exists()).toBe(false)
    wrapper.unmount()
  })

  // 场景：明细表传入的键盘处理器和数据网格定位属性必须落到真实触发按钮。
  it('向触发按钮透传网格定位与键盘事件', async () => {
    // Given 一个明细表单元格选择器和单元格键盘处理器。
    const onKeydown = vi.fn()
    const wrapper = mount(ZSelect, {
      props: {
        ariaLabel: '明细状态',
        options: [{ value: 'Draft', label: '草稿' }],
      },
      attrs: {
        'data-grid-cell': 'items-0-2',
        onKeydown,
      },
    })
    const trigger = wrapper.get('button[aria-label="明细状态"]')

    // When 用户在单元格选择器上按方向键。
    await trigger.trigger('keydown', { key: 'ArrowDown' })

    // Then 表格导航可从实际 SelectTrigger 收到事件和定位标识。
    expect(trigger.attributes('data-grid-cell')).toBe('items-0-2')
    expect(onKeydown).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  // 场景：调用方要求填满快速筛选字段容器时，触发按钮必须有真实的 100% 宽度。
  it('兑现 full-width 触发器布局约定', () => {
    // Given 一个要求填满父容器的选择器。
    const wrapper = mount(ZSelect, {
      props: {
        modelValue: '',
        ariaLabel: '状态',
        triggerClass: 'w-full',
        options: [{ value: '', label: '全部状态' }, { value: 'Draft', label: '草稿' }],
      },
    })

    // When 读取实际触发按钮样式。
    const trigger = wrapper.get('button[aria-label="状态"]')

    // Then 除 Tailwind 类之外，组件还明确设置真实宽度，避免按钮退化为内容宽度。
    expect(trigger.classes()).toContain('w-full')
    expect(trigger.attributes('style')).toContain('width: 100%')
    wrapper.unmount()
  })

  // 场景：选择器通过方向键打开、Home / End 定位，并能用 Enter 确认选项。
  it('提供完整的键盘选项导航', async () => {
    // Given 一个含有禁用项和多个可选项的选择器。
    const wrapper = mount(ZSelect, {
      attachTo: document.body,
      props: {
        modelValue: 'supplier',
        ariaLabel: '搜索字段范围',
        options: [
          { value: 'all', label: '全部字段' },
          { value: 'supplier', label: '供应商' },
          { value: 'disabled', label: '不可用', disabled: true },
          { value: 'status', label: '状态' },
        ],
      },
    })
    const trigger = wrapper.get('button[aria-label="搜索字段范围"]')

    // When 用 ArrowDown 打开列表，再用 End 跳到最后一个可用选项。
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    const listOptions = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(listOptions).toHaveLength(4)
    expect(listOptions.every(option => !option.classList.contains('ztx-focus-ring') && option.classList.contains('outline-none'))).toBe(true)
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await flushPromises()
    expect((document.activeElement as HTMLElement).textContent).toContain('状态')

    // Then Enter 选择末尾可用选项，并通过 v-model 发出更新。
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['status'])

    // When 再次打开列表并使用 Home 定位第一个选项。
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    await flushPromises()

    // Then 第一个可用选项获得焦点，Enter 可以选择它。
    expect((document.activeElement as HTMLElement).textContent).toContain('全部字段')
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['all'])
    wrapper.unmount()
  })



  // 场景：Quick Entry 等模态框内的选择器弹层必须显示在对话框遮罩之上。
  it('选择弹层层级高于模态对话框遮罩', async () => {
    // Given 一个挂载到页面根节点的选择器。
    const wrapper = mount(ZSelect, {
      attachTo: document.body,
      props: {
        ariaLabel: '物料类型',
        options: [{ value: 'Raw Material', label: 'Raw Material' }],
      },
    })

    // When 用户打开选择列表。
    await wrapper.get('button[aria-label="物料类型"]').trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()

    // Then Portal 弹层的层级高于 Dialog，选项不会被模态遮罩拦截。
    const listbox = document.querySelector('[role="listbox"]')
    expect(listbox).not.toBeNull()
    expect(listbox?.classList.contains('z-[calc(var(--ztx-layer-dialog)+1)]')).toBe(true)
    wrapper.unmount()
  })

  // 场景：空字符串是业务层合法的选择值，不能直接传给 Reka UI 的 SelectItem。
  it('保留空字符串选项的 v-model 契约', async () => {
    // Given 一个包含“全部字段”空值选项和普通选项的选择器。
    const wrapper = mount(ZSelect, {
      attachTo: document.body,
      props: {
        modelValue: '',
        name: 'filter-field',
        ariaLabel: '搜索字段范围',
        options: [
          { value: '', label: '全部字段' },
          { value: 'supplier', label: '供应商' },
        ],
      },
    })
    const trigger = wrapper.get('button[aria-label="搜索字段范围"]')
    const formValue = wrapper.get('select[name="filter-field"]')

    // When 初始空值映射到内部选项，再用 End / Enter 选择普通值。
    expect(trigger.text()).toContain('全部字段')
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await flushPromises()
    expect((document.activeElement as HTMLElement).textContent).toContain('供应商')
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()

    // Then 对外 v-model 仍输出原始业务值。
    expect(wrapper.emitted('update:modelValue')).toContainEqual(['supplier'])
    expect((formValue.element as HTMLSelectElement).value).toBe('supplier')

    // When 再次打开并用 Home / Enter 选择空值项。
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    await flushPromises()
    expect((document.activeElement as HTMLElement).textContent).toContain('全部字段')
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()

    // Then 组件将内部哨兵值还原为空字符串。
    expect(wrapper.emitted('update:modelValue')).toContainEqual([''])
    wrapper.unmount()
  })

  // 场景：Escape 应关闭选择器并将焦点还给触发按钮。
  it('Escape 关闭列表并恢复触发按钮焦点', async () => {
    // Given 已打开的选择器列表。
    const wrapper = mount(ZSelect, {
      attachTo: document.body,
      props: {
        ariaLabel: '状态',
        options: [{ value: 'draft', label: '草稿' }, { value: 'submitted', label: '已提交' }],
      },
    })
    const trigger = wrapper.get('button[aria-label="状态"]')
    await trigger.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()

    // When 用户按 Escape。
    ;(document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    // Then 列表关闭并从弹层 DOM 卸载，焦点返回触发按钮。
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(trigger.element).toBe(document.activeElement)
    wrapper.unmount()
  })

  // 场景：对话框内的选择器弹层必须位于对话框遮罩之上。
  it('支持对话框内的弹层层级', async () => {
    // Given 一个声明 dialog 层级的选择器。
    const wrapper = mount(ZSelect, {
      attachTo: document.body,
      props: {
        layer: 'dialog',
        ariaLabel: '物料类型',
        options: [{ value: 'raw', label: 'Raw Material' }],
      },
    })
    // When 打开选择器。
    await wrapper.get('button[aria-label="物料类型"]').trigger('click')
    await flushPromises()
    // Then Portal 弹层层级高于对话框遮罩。
    const content = document.querySelector('[role="listbox"]')?.parentElement
    expect(content?.getAttribute('style')).toContain('z-index: calc(var(--ztx-layer-dialog) + 1)')
    wrapper.unmount()
  })
})
