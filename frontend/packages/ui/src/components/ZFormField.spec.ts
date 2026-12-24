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

  // 场景：横向字段可按需左对齐标签，默认仍保持右对齐。
  it('支持配置横向标签对齐方式', () => {
    // Given 一个指定左对齐的字段和一个使用默认设置的字段。
    const leftAligned = mount(ZFormField, { props: { label: '供应商', labelAlign: 'left' }, slots: { default: () => h('input') } })
    const defaultAligned = mount(ZFormField, { props: { label: '采购日期' }, slots: { default: () => h('input') } })
    const grouped = mount(ZFormField, { props: { label: '采购订单编号', labelAlign: 'left', labelWidth: '6.75em' }, slots: { default: () => h('input') } })

    // When 读取两个字段标签的对齐样式。
    const leftLabel = leftAligned.get('label')
    const defaultLabel = defaultAligned.get('label')

    // Then 指定字段左对齐，未配置字段继续使用原来的右对齐。
    expect(leftLabel.classes()).toContain('min-[761px]:w-auto')
    expect(leftLabel.classes()).toContain('min-[761px]:justify-start')
    expect(grouped.get('label').classes()).toContain('min-[761px]:w-[var(--ztx-form-label-width)]')
    expect(grouped.get('label').attributes('style')).toContain('--ztx-form-label-width: 6.75em')
    expect(leftLabel.classes()).toContain('min-[761px]:text-left')
    expect(leftAligned.get('.ztx-form-field').classes()).toContain('min-[761px]:gap-2')
    expect(defaultLabel.classes()).toContain('min-[761px]:w-28')
    expect(defaultLabel.classes()).toContain('min-[761px]:justify-end')
    expect(defaultLabel.classes()).toContain('min-[761px]:text-right')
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
