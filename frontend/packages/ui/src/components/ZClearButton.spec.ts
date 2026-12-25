import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZClearButton from './ZClearButton.vue'

describe('ZClearButton', () => {
  // 场景：不同输入控件使用同一个可访问的清除操作，并共享悬停与键盘焦点行为。
  it('提供统一的清除按钮样式和标签', async () => {
    // Given 一个日期字段的清除按钮。
    const wrapper = mount(ZClearButton, { props: { label: '清除日期' } })
    const button = wrapper.get('button')

    // When 检查其可访问名称与交互样式。
    // Then 清除按钮使用统一图标、尺寸，鼠标悬停或键盘聚焦按钮时显示。
    expect(button.attributes('type')).toBe('button')
    expect(button.attributes('aria-label')).toBe('清除日期')
    expect(button.classes()).toContain('ztx-control-clear')
    expect(button.classes()).toContain('group-hover:opacity-100')
    expect(button.classes()).toContain('focus-visible:opacity-100')
    expect(button.classes()).toContain('opacity-0')
    expect(button.classes()).not.toContain('group-focus-within:opacity-100')
    expect(button.find('svg').attributes('aria-hidden')).toBe('true')

    // When 用户点击清除按钮。
    await button.trigger('click')

    // Then 组件向所属字段发出清除事件。
    expect(wrapper.emitted('click')).toHaveLength(1)
    wrapper.unmount()
  })
})
