import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZCheckbox from './ZCheckbox.vue'

describe('ZCheckbox', () => {
  // 场景：复选框应支持双向选中、禁用和错误状态。
  it('支持选中状态及统一交互语义', async () => {
    // Given 一个未选中且可操作的复选框。
    const wrapper = mount(ZCheckbox, { props: { modelValue: false }, slots: { default: '启用' } })
    const input = wrapper.get('input[type="checkbox"]')

    // When 用户勾选复选框。
    await input.setValue(true)

    // Then 组件发出新值，并保留键盘焦点反馈。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([true])
    expect(input.classes()).toContain('ztx-checkbox-input')
    expect(input.classes()).toContain('ztx-focus-ring')
    expect(wrapper.text()).toBe('启用')
  })

  // 场景：数据表格部分选中时应呈现原生 indeterminate 和 ARIA mixed 状态。
  it('支持受控的混合选中状态', () => {
    // Given 一个已勾选模型但处于部分选中状态的复选框。
    const wrapper = mount(ZCheckbox, {
      props: { modelValue: false, indeterminate: true, ariaLabel: '选择当前页全部行' },
    })
    const input = wrapper.get('input[type="checkbox"]')

    // Then 混合状态只影响展示语义，不改变布尔 v-model。
    expect((input.element as HTMLInputElement).indeterminate).toBe(true)
    expect(input.attributes('aria-checked')).toBe('mixed')
    expect(input.attributes('checked')).toBeUndefined()
  })

  // 场景：密集数据表格中的复选框不应强制撑高数据行。
  it('支持紧凑展示且默认保留普通控件高度', () => {
    // Given 默认复选框与表格紧凑复选框。
    const regular = mount(ZCheckbox)
    const compact = mount(ZCheckbox, { props: { compact: true } })

    // Then 默认保留表单热区；紧凑模式不额外增加最小高度。
    expect(regular.get('label').classes()).toContain('min-h-ztx-control-sm')
    expect(compact.get('label').classes()).not.toContain('min-h-ztx-control-sm')
  })

  // 场景：禁用复选框不可操作，错误状态应暴露给辅助技术。
  it('呈现禁用和错误状态', () => {
    // Given 一个禁用且校验失败的复选框。
    const wrapper = mount(ZCheckbox, { props: { disabled: true, invalid: true, ariaLabel: '接受条款' } })
    const input = wrapper.get('input')

    // When 读取控件状态。
    // Then 原生禁用语义、可访问名称和错误语义均存在。
    expect(input.attributes('disabled')).toBeDefined()
    expect(input.attributes('aria-label')).toBe('接受条款')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(wrapper.classes()).toContain('cursor-not-allowed')
  })
})
