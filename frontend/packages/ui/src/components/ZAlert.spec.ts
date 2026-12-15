import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { ZAlert } from '@ztx/ui'

describe('ZAlert', () => {
  // 场景：反馈组件应按语义输出状态或错误提示。
  it('输出正确的错误语义角色', () => {
    // Given 使用错误反馈组件
    const wrapper = mount(ZAlert, { props: { tone: 'error', role: 'alert' }, slots: { default: '保存失败' } })
    // When 组件完成渲染
    // Then 提示具有错误样式和 alert 语义
    expect(wrapper.classes()).toContain('is-error')
    expect(wrapper.attributes('role')).toBe('alert')
    expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(true)
  })

  // 场景：冲突提示应使用警告语义。
  it('支持警告语义', () => {
    const wrapper = mount(ZAlert, { props: { tone: 'warning', role: 'alert' }, slots: { default: '数据已被其他用户修改' } })
    expect(wrapper.classes()).toContain('is-warning')
    expect(wrapper.attributes('role')).toBe('alert')
  })
})
