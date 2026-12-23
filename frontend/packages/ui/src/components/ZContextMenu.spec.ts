import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZContextMenu from './ZContextMenu.vue'
import ZContextMenuItem from './ZContextMenuItem.vue'
import ZContextMenuSeparator from './ZContextMenuSeparator.vue'

describe('ZContextMenu', () => {
  // 场景：右键菜单应把触发内容与 Teleport 菜单内容组合为一个可访问组件。
  it('呈现具名触发区域和带可访问名称的菜单内容', () => {
    // Given 一个以采购订单标签为触发目标的上下文菜单。
    const wrapper = mount(ZContextMenu, {
      props: { label: '采购订单 标签操作' },
      slots: {
        trigger: '<div data-testid="tab-trigger">采购订单</div>',
        default: '<button role="menuitem">关闭当前标签</button>',
      },
      global: {
        stubs: {
          ContextMenuRoot: { template: '<div><slot /></div>' },
          ContextMenuTrigger: { template: '<div><slot /></div>' },
          ContextMenuPortal: { template: '<div><slot /></div>' },
          ContextMenuContent: {
            template: '<div role="menu" v-bind="$attrs"><slot /></div>',
          },
        },
      },
    })

    // When 菜单组件完成渲染。
    // Then 触发区域保持原有内容，菜单通过名称与 role 暴露给辅助技术。
    expect(wrapper.get('[data-testid="tab-trigger"]').text()).toBe('采购订单')
    expect(wrapper.get('[role="menu"]').attributes('aria-label')).toBe('采购订单 标签操作')
    expect(wrapper.get('[role="menu"]').attributes('data-ztx-overlay')).toBeDefined()
  })
})

describe('ZContextMenuItem', () => {
  // 场景：危险操作与禁用操作应复用统一菜单项样式和语义。
  it('呈现危险样式并传递禁用状态', () => {
    // Given 一个禁用的关闭全部标签操作。
    const wrapper = mount(ZContextMenuItem, {
      props: { disabled: true, tone: 'danger' },
      slots: { default: '关闭全部标签' },
      global: {
        stubs: {
          ContextMenuItem: {
            props: { disabled: Boolean },
            template: '<button role="menuitem" :disabled="disabled"><slot /></button>',
          },
        },
      },
    })
    const item = wrapper.get('[role="menuitem"]')

    // When 菜单项完成渲染。
    // Then 菜单项保留危险语义、统一高亮状态和禁用状态。
    expect(item.text()).toBe('关闭全部标签')
    expect(item.classes()).toContain('data-[highlighted]:bg-ztx-danger-soft')
    expect(item.classes()).toContain('ztx-focus-ring')
    expect(item.attributes('disabled')).toBeDefined()
  })
})

describe('ZContextMenuSeparator', () => {
  // 场景：菜单分组分隔线应使用统一边框色与垂直间距。
  it('呈现轻量菜单分隔线', () => {
    // Given 两组需要区分的标签批量操作。
    const wrapper = mount(ZContextMenuSeparator, {
      global: { stubs: { ContextMenuSeparator: { template: '<div v-bind="$attrs" />' } } },
    })

    // When 分隔线完成渲染。
    // Then 使用一像素 Token 边框色分隔菜单操作。
    expect(wrapper.get('div').classes()).toContain('bg-ztx-border')
    expect(wrapper.get('div').classes()).toContain('h-px')
  })
})
