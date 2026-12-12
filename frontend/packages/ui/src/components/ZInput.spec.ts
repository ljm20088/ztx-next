import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { ZInput } from '@ztx/ui'

describe('ZInput', () => {
  // 场景：输入控件应双向同步值，并统一呈现无效状态。
  it('同步 v-model 并支持无效状态', async () => {
    // Given 使用 ZInput 并设置初始值
    const wrapper = mount(ZInput, { props: { modelValue: 'ZTX', invalid: true }, attrs: { id: 'account-password', required: true, autocomplete: 'current-password' } })
    // When 用户修改输入内容
    const input = wrapper.find('input')
    await input.setValue('ZTX ERP')
    // Then 组件发出新值并呈现无效状态
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['ZTX ERP'])
    expect(wrapper.emitted('valueChange')?.[0]).toEqual(['ZTX ERP'])
    expect(wrapper.emitted('input')?.[0]?.[0]).toBeInstanceOf(Event)
    expect((wrapper.emitted('input')?.[0]?.[0] as Event).target).toBeTruthy()
    await input.trigger('change')
    expect(wrapper.emitted('valueChange')).toHaveLength(1)
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('enter')).toEqual([[]])
    expect(wrapper.attributes('aria-invalid')).toBe('true')
    expect(wrapper.attributes('id')).toBe('account-password')
    expect(wrapper.attributes('required')).toBeDefined()
    expect(wrapper.attributes('autocomplete')).toBe('current-password')
  })
})
