import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZDropdownMenu from './ZDropdownMenu.vue'

describe('ZDropdownMenu', () => {
  // 场景：下拉菜单触发器应提供可访问名称、展开语义和统一键盘焦点。
  it('呈现可访问的菜单触发器与键盘焦点状态', () => {
    // Given 一个名为更多操作的下拉菜单。
    const wrapper = mount(ZDropdownMenu, { props: { label: '更多操作' }, slots: { trigger: '<span>⋯</span>' } })

    // When 读取菜单触发器。
    const trigger = wrapper.get('button')

    // Then 触发器名称、菜单语义和焦点反馈符合组件规范。
    expect(trigger.attributes('aria-label')).toBe('更多操作')
    expect(trigger.attributes('aria-haspopup')).toBe('menu')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(trigger.classes()).toContain('focus-visible:ring-2')
    expect(trigger.classes()).toContain('active:bg-ztx-surface-soft')
  })
})
