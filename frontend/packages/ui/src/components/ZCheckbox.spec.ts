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
