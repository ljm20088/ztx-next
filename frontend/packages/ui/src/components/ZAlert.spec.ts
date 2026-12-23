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

  // 场景：成功与警告提示应使用对应的柔和底色和专用文字色。
  it('成功与警告提示使用语义底色和文字 Token', () => {
    // Given 成功、警告两种反馈状态。
    const success = mount(ZAlert, { props: { tone: 'success' }, slots: { default: '保存成功' } })
    const warning = mount(ZAlert, { props: { tone: 'warning' }, slots: { default: '等待确认' } })

    // When 读取反馈组件状态样式。
    // Then 使用专属 soft 背景和专属文字色，而不是通用表面色。
    expect(success.classes()).toContain('bg-ztx-success-soft')
    expect(success.classes()).toContain('text-ztx-success-text')
    expect(warning.classes()).toContain('bg-ztx-warning-soft')
    expect(warning.classes()).toContain('text-ztx-warning-text')
  })

  // 场景：冲突提示应使用警告语义。
  it('支持警告语义', () => {
    const wrapper = mount(ZAlert, { props: { tone: 'warning', role: 'alert' }, slots: { default: '数据已被其他用户修改' } })
    expect(wrapper.classes()).toContain('is-warning')
    expect(wrapper.attributes('role')).toBe('alert')
  })
})
