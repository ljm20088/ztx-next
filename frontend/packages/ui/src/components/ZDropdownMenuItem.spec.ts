import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZDropdownMenuItem from './ZDropdownMenuItem.vue'

describe('ZDropdownMenuItem', () => {
  // 场景：菜单项应统一提供高亮反馈和禁用语义。
  it('呈现高亮状态样式并传递禁用状态', () => {
    // Given 一个禁用的导出菜单项。
    const wrapper = mount(ZDropdownMenuItem, {
      props: { disabled: true },
      slots: { default: '导出' },
    })

    // When 菜单项完成渲染。
    // Then 高亮与禁用状态均使用统一语义样式。
    expect(wrapper.text()).toBe('导出')
    expect(wrapper.classes()).toContain('data-[highlighted]:bg-ztx-surface-warm')
    expect(wrapper.classes()).toContain('data-[disabled]:opacity-40')
    expect(wrapper.attributes('data-disabled')).toBeDefined()
  })
})
