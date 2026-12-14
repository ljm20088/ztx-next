import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZPopover from './ZPopover.vue'

describe('ZPopover', () => {
  // 场景：Popover 触发器应提供可访问名称、展开语义和统一键盘焦点。
  it('呈现可访问的触发器与键盘焦点状态', () => {
    // Given 一个名为列设置的 Popover。
    const wrapper = mount(ZPopover, { props: { label: '列设置' }, slots: { trigger: '<span>⋯</span>' } })

    // When 读取触发器。
    const trigger = wrapper.get('button')

    // Then 触发器名称、弹层语义和焦点反馈符合组件规范。
    expect(trigger.attributes('aria-label')).toBe('列设置')
    expect(trigger.attributes('aria-haspopup')).toBe('dialog')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(trigger.classes()).toContain('focus-visible:ring-2')
    expect(trigger.classes()).toContain('active:bg-ztx-surface-soft')
  })
})
