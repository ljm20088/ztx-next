import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZPasswordInput from './ZPasswordInput.vue'

describe('ZPasswordInput', () => {
  // 场景：密码默认隐藏，用户可通过有明确名称的图标按钮切换显隐。
  it('切换密码显隐并保留输入属性', async () => {
    // Given 一个带必填约束和双向绑定的密码输入框。
    const wrapper = mount(ZPasswordInput, {
      props: { modelValue: 'secret-value' },
      attrs: { id: 'account-password', required: true, autocomplete: 'current-password' },
      global: { stubs: { ZTooltip: { template: '<div><slot /></div>' } } },
    })
    const input = wrapper.get('input')

    // When 密码输入框首次渲染。
    // Then 密码默认隐藏，原生属性和输入值保持不变。
    expect(input.attributes('type')).toBe('password')
    expect(input.attributes('id')).toBe('account-password')
    expect(input.attributes('required')).toBeDefined()
    expect(input.attributes('autocomplete')).toBe('current-password')
    expect((input.element as HTMLInputElement).value).toBe('secret-value')

    // When 用户点击显示密码，再点击隐藏密码。
    await wrapper.get('button[aria-label="显示密码"]').trigger('click')
    // Then 输入框切换为明文并更新按钮可访问名称。
    expect(wrapper.get('input').attributes('type')).toBe('text')
    expect(wrapper.get('button').attributes('aria-label')).toBe('隐藏密码')
    await wrapper.get('button[aria-label="隐藏密码"]').trigger('click')
    expect(wrapper.get('input').attributes('type')).toBe('password')
  })

  // 场景：密码输入值仍由父组件控制，显隐切换不能改变绑定值。
  it('转发输入值更新事件', async () => {
    // Given 一个由父组件控制的密码输入框。
    const wrapper = mount(ZPasswordInput, {
      props: { modelValue: '' },
      global: { stubs: { ZTooltip: { template: '<div><slot /></div>' } } },
    })

    // When 用户输入密码。
    await wrapper.get('input').setValue('new-secret')

    // Then 向父组件发出标准 v-model 更新事件。
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['new-secret'])
  })
})
