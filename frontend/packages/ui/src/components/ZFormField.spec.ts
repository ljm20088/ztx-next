import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { ZFormField } from '@ztx/ui'

describe('ZFormField', () => {
  // 场景：表单字段应统一提供标签、辅助说明和服务端错误。
  it('关联标签并展示提示和错误', () => {
    // Given 使用带字段 ID 的表单字段
    const wrapper = mount(ZFormField, { props: { label: '企业编码', fieldId: 'tenant-code', required: true, hint: '请输入企业编码', error: '编码已存在' }, slots: { default: () => h('input', { id: 'tenant-code' }) } })
    // When 组件完成渲染
    // Then 标签关联控件且提示文本可见
    expect(wrapper.find('label').attributes('for')).toBe('tenant-code')
    expect(wrapper.text()).toContain('企业编码')
    expect(wrapper.text()).toContain('请输入企业编码')
    expect(wrapper.find('[role="alert"]').text()).toBe('编码已存在')
    expect(wrapper.find('[role="alert"]').attributes('id')).toBe('tenant-code-error')
    expect(wrapper.find('[role="alert"] [aria-hidden="true"]').exists()).toBe(true)
  })
})
