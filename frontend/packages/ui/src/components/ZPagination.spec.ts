import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZInput from './ZInput.vue'
import ZPagination from './ZPagination.vue'
import ZSelect from './ZSelect.vue'

describe('ZPagination', () => {
  // 场景：分页显示总数、当前页、页码范围和首尾禁用状态。
  it('展示分页摘要并正确处理页码边界', async () => {
    // Given 当前位于第 3 页，总数 105 条，每页 20 条。
    const wrapper = mount(ZPagination, { props: { page: 3, pageSize: 20, total: 105 } })

    // When 读取分页摘要与页码按钮。
    // Then 显示 6 页、当前页和五个连续页码；上一页与下一页均可操作。
    expect(wrapper.text()).toContain('共 105 条')
    expect(wrapper.text()).toContain('第 3 / 6 页')
    expect(wrapper.find('[aria-current="page"]').text()).toBe('3')
    // Given 页码按钮采用响应式控件尺寸 Token，When 检查组件契约，Then 桌面为 32px、Pad 触屏为 40px。
    expect(wrapper.find('[aria-current="page"]').classes()).toContain('h-ztx-control')
    expect(wrapper.find('[aria-current="page"]').classes()).toContain('w-ztx-control')
    expect(wrapper.findAll('button[aria-label^="第 "]').map(button => button.text())).toEqual(['1', '2', '3', '4', '5'])
    expect(wrapper.get('button[aria-label="上一页"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('button[aria-label="下一页"]').attributes('disabled')).toBeUndefined()

    // When 用户连续翻页，且父级分别将受控页码更新到下一页。
    const nextPage = wrapper.get('button[aria-label="下一页"]')
    await nextPage.trigger('click')
    expect(wrapper.emitted('update:page')).toEqual([[4]])
    await wrapper.setProps({ page: 4 })
    await nextPage.trigger('click')
    expect(wrapper.emitted('update:page')).toEqual([[4], [5]])
    await wrapper.setProps({ page: 5 })
    await nextPage.trigger('click')

    // Then 发出第 6 页更新意图；父级更新到末页后禁用下一页。
    expect(wrapper.emitted('update:page')).toEqual([[4], [5], [6]])
    await wrapper.setProps({ page: 6 })
    expect(wrapper.text()).toContain('第 6 / 6 页')
    expect(nextPage.attributes('disabled')).toBeDefined()
  })

  // 场景：每页条数变化只向父级发送意图，不接管父级分页状态。
  it('发出每页条数变化并兼容当前自定义页大小', () => {
    // Given 当前 DataGrid 使用特殊页大小 1，选项配置不包含该值。
    const wrapper = mount(ZPagination, {
      props: { page: 1, pageSize: 1, total: 3, pageSizeOptions: [10, 20, 50] },
    })
    const select = wrapper.findComponent(ZSelect)

    // Then 当前页大小仍出现在选项中，避免 Select 显示为空值。
    expect((select.props('options') as Array<{ value: string }>).map(option => option.value)).toEqual(['1', '10', '20', '50'])

    // When 用户选择每页 20 条。
    select.vm.$emit('update:modelValue', '20')

    // Then 组件只发出 pageSize 变更，不擅自修改 page。
    expect(wrapper.emitted('update:pageSize')).toEqual([[20]])
    expect(wrapper.emitted('update:page')).toBeUndefined()
  })

  // 场景：列表紧凑分页通过下拉选择“全部”，内部以 pageSize=0 请求全部匹配数据。
  it('紧凑分页通过“全部”选项切换为不分页模式', async () => {
    // Given 当前共 21 条记录，每页显示 20 条。
    const wrapper = mount(ZPagination, {
      props: { page: 1, pageSize: 20, total: 21, selectedCount: 2, compact: true, allowAll: true },
    })
    const select = wrapper.findComponent(ZSelect)
    const options = select.props('options') as Array<{ value: string; label: string }>

    // Then 页大小选择器按 10/20/50/100/全部 排列。
    expect(options.map(option => [option.value, option.label])).toEqual([
      ['10', '10/页'],
      ['20', '20/页'],
      ['50', '50/页'],
      ['100', '100/页'],
      ['0', '全部'],
    ])
    expect(wrapper.get('button[aria-label="第 1 页"]').classes()).toContain('text-ztx-caption')
    expect(wrapper.get('button[aria-label="第 1 页"]').classes()).toContain('bg-ztx-accent-soft')
    expect(wrapper.get('button[aria-label="第 1 页"]').classes()).toContain('font-medium')
    expect(wrapper.get('button[aria-label="第 1 页"]').classes()).not.toContain('bg-ztx-primary')
    expect(wrapper.get('button[aria-label="第 2 页"]').classes()).toContain('text-ztx-muted')
    expect(wrapper.text()).toContain('已选 2 条')
    expect(wrapper.find('nav').classes()).toContain('items-center')
    expect(select.props('triggerClass')).toContain('!h-ztx-control')
    expect(select.props('triggerClass')).not.toContain('!h-ztx-control-sm')

    // When 用户选择“全部”。
    select.vm.$emit('update:modelValue', '0')

    // Then 向列表请求层发送 pageSize=0，分页器收敛为一页。
    expect(wrapper.emitted('update:pageSize')).toEqual([[0]])
    await wrapper.setProps({ pageSize: 0 })
    expect(select.props('modelValue')).toBe('0')
    expect(wrapper.text()).toContain('第 1 / 1 页（21 条记录）')
    expect(wrapper.text()).toContain('已选 2 条')
  })

  // 场景：快速跳页只接受有效整数，不允许越界或小数页码。
  it('提交有效跳页并拒绝无效跳页', () => {
    // Given 总共 9 页的分页器。
    const wrapper = mount(ZPagination, { props: { page: 2, pageSize: 10, total: 90 } })
    const input = wrapper.findComponent(ZInput)

    // When 用户输入有效页码并按 Enter。
    input.vm.$emit('update:modelValue', '7')
    input.vm.$emit('enter')

    // Then 发出第 7 页请求意图。
    expect(wrapper.emitted('update:page')).toEqual([[7]])

    // When 用户输入越界页码或小数页码。
    input.vm.$emit('update:modelValue', '99')
    input.vm.$emit('enter')
    input.vm.$emit('update:modelValue', '2.5')
    input.vm.$emit('enter')

    // Then 不再发出页码事件，输入恢复为当前受控页码。
    expect(wrapper.emitted('update:page')).toHaveLength(1)
    expect(wrapper.findComponent(ZInput).props('modelValue')).toBe('2')
  })

  // 场景：零记录也保留一页的稳定状态，并禁用无效导航。
  it('零记录时显示一页并禁用上一页和下一页', () => {
    // Given 总记录数为零。
    const wrapper = mount(ZPagination, { props: { page: 1, pageSize: 20, total: 0 } })

    // Then 保留稳定的一页状态，且前后翻页不可操作。
    expect(wrapper.text()).toContain('共 0 条')
    expect(wrapper.text()).toContain('第 1 / 1 页')
    expect(wrapper.get('button[aria-label="上一页"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-label="下一页"]').attributes('disabled')).toBeDefined()
  })

  // 场景：分页禁用时不发出导航或页大小变更事件。
  it('禁用状态阻止所有分页意图', async () => {
    // Given 分页组件处于加载状态。
    const wrapper = mount(ZPagination, { props: { page: 2, pageSize: 10, total: 50, disabled: true } })

    // When 用户点击其它页码或触发 Select 更新。
    await wrapper.get('button[aria-label="第 3 页"]').trigger('click')
    wrapper.findComponent(ZSelect).vm.$emit('update:modelValue', '20')

    // Then 不发送任何更新事件。
    expect(wrapper.emitted('update:page')).toBeUndefined()
    expect(wrapper.emitted('update:pageSize')).toBeUndefined()
  })
})
