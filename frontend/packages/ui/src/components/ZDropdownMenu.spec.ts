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

  // 场景：长菜单必须在视口高度内滚动，并参与全局浮层边界判定。
  it('限制菜单最大高度并注册全局浮层边界', () => {
    // Given 一个包含多个操作的下拉菜单。
    const wrapper = mount(ZDropdownMenu, {
      props: { label: '更多操作' },
      slots: { trigger: '<span>⋯</span>', default: '<button>操作</button>' },
      global: {
        stubs: {
          DropdownMenuRoot: { template: '<div><slot /></div>' },
          DropdownMenuTrigger: { template: '<div><slot /></div>' },
          DropdownMenuPortal: { template: '<div><slot /></div>' },
          DropdownMenuContent: { template: '<div role="menu" v-bind="$attrs"><slot /></div>' },
        },
      },
    })

    // When 下拉菜单内容完成渲染。
    const menu = wrapper.get('[role="menu"]')

    // Then 菜单限制最大高度、支持内部滚动，并作为全局浮层被父级识别。
    expect(menu.attributes('data-ztx-overlay')).toBeDefined()
    expect(menu.classes()).toContain('max-h-[min(70dvh,42rem)]')
    expect(menu.classes()).toContain('overflow-y-auto')
    expect(menu.classes()).toContain('overscroll-contain')
  })
})
