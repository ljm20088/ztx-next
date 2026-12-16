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
    expect(wrapper.find('.ztx-form-field__required').exists()).toBe(true)
    expect(wrapper.find('.ztx-form-field__required').attributes('aria-hidden')).toBe('true')
    expect(wrapper.find('.ztx-form-field__required').classes()).toContain("before:content-['*']")
    expect(wrapper.find('label').text()).not.toContain(':')
    expect(wrapper.text()).toContain('请输入企业编码')
    expect(wrapper.find('[role="alert"]').text()).toBe('编码已存在')
    expect(wrapper.find('[role="alert"]').attributes('id')).toBe('tenant-code-error')
    expect(wrapper.find('[role="alert"] [aria-hidden="true"]').exists()).toBe(true)
  })

  // 场景：纵向字段同样只显示字段名与必填星号，不插入冒号。
  it('必填标记紧跟字段文字且不显示冒号', () => {
    // Given 一个纵向排列的必填字段。
    const wrapper = mount(ZFormField, { props: { label: '供应商', required: true, orientation: 'vertical' }, slots: { default: () => h('input') } })

    // When 读取标签内容与标记顺序。
    const label = wrapper.get('label')
    // Then 标签的可访问名称仍为字段名，星号仅通过 aria-hidden 装饰呈现，不包含冒号。
    expect(label.text()).toBe('供应商')
    expect(label.find('.ztx-form-field__required').classes()).toContain("before:content-['*']")
    expect(label.find('.ztx-form-field__required').attributes('aria-hidden')).toBe('true')
    expect(label.text()).not.toContain(':')
  })
})
