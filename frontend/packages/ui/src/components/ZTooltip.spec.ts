import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZTooltip from './ZTooltip.vue'

describe('ZTooltip', () => {
  // 场景：Tooltip 应使用统一浮层层级，并注册为全局浮层。
  it('呈现统一层级与浮层边界标记', () => {
    // Given 一个用于提示的键盘可访问按钮。
    const wrapper = mount(ZTooltip, {
      props: { text: '刷新数据' },
      slots: { default: '<button aria-label="刷新">刷新</button>' },
      global: {
        stubs: {
          TooltipProvider: { template: '<div><slot /></div>' },
          TooltipRoot: { template: '<div><slot /></div>' },
          TooltipTrigger: { template: '<div><slot /></div>' },
          TooltipPortal: { template: '<div><slot /></div>' },
          TooltipContent: { template: '<div role="tooltip" v-bind="$attrs"><slot /></div>' },
          TooltipArrow: true,
        },
      },
    })

    // When Tooltip 完成渲染。
    const tooltip = wrapper.get('[role="tooltip"]')

    // Then Tooltip 具备浮层边界标记、统一层级和受限宽度。
    expect(tooltip.attributes('data-ztx-overlay')).toBeDefined()
    expect(tooltip.classes()).toContain('z-[var(--ztx-layer-popover)]')
    expect(tooltip.classes()).toContain('max-w-xs')
  })
})
