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
    expect(wrapper.emitted('input')?.[0]).toEqual(['ZTX ERP'])
    await input.trigger('change')
    expect(wrapper.emitted('valueChange')).toHaveLength(1)
    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.element.dispatchEvent(enterEvent)
    expect(enterEvent.defaultPrevented).toBe(false)
    expect(wrapper.emitted('enter')).toEqual([[]])
    expect(wrapper.attributes('aria-invalid')).toBe('true')
    expect(wrapper.attributes('id')).toBe('account-password')
    expect(wrapper.attributes('required')).toBeDefined()
    expect(wrapper.attributes('autocomplete')).toBe('current-password')
  })

  // 场景：日期与数值输入应使用等宽数字，普通文本不强制改变数字排版。
  it('仅对日期和数值输入启用等宽数字', () => {
    // Given 日期、数值和普通文本三种输入。
    const date = mount(ZInput, { props: { type: 'date' } })
    const number = mount(ZInput, { props: { type: 'number' } })
    const text = mount(ZInput, { props: { type: 'text' } })

    // When 组件渲染。
    // Then 日期和数值输入使用 tabular-nums，普通文本保持默认。
    expect(date.classes()).toContain('tabular-nums')
    expect(number.classes()).toContain('tabular-nums')
    expect(text.classes()).not.toContain('tabular-nums')
  })

  // 场景：无效输入聚焦时必须保留错误语义，不能被普通焦点色覆盖。
  // 场景：数字输入默认隐藏浏览器 spinner，但可按字段配置显式保留。
  it('数字 spinner 采用显式字段策略', () => {
    // Given 默认数字输入与启用步进控件的数字输入。
    const plain = mount(ZInput, { props: { type: 'number' } })
    const stepped = mount(ZInput, { props: { type: 'number', showStepper: true } })
    // When 读取输入装饰配置。
    // Then 默认不显示 UA spinner，只有明确启用时才保留原生步进装饰。
    expect(plain.classes()).toContain('ztx-input-number')
    expect(plain.attributes('data-show-stepper')).toBeUndefined()
    expect(stepped.attributes('data-show-stepper')).toBe('true')
  })

  it('无效状态在键盘聚焦时仍使用错误边框和错误焦点环', () => {
    // Given 一个校验失败的输入框。
    const wrapper = mount(ZInput, { props: { invalid: true } })

    // When 输入框获得焦点。
    // Then 错误语义与焦点反馈保持一致。
    expect(wrapper.attributes('aria-invalid')).toBe('true')
    expect(wrapper.classes()).toContain('border-ztx-danger')
    expect(wrapper.classes()).toContain('ztx-control-focus')
    expect(wrapper.classes()).toContain('border-ztx-danger')
    expect(wrapper.classes()).toContain('ztx-control-focus')
    expect(wrapper.classes().some(className => className.startsWith('focus:'))).toBe(false)
  })
})
