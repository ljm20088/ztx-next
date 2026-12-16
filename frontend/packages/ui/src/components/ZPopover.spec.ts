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
    expect(trigger.attributes('title')).toBeUndefined()
    expect(trigger.attributes('aria-haspopup')).toBe('dialog')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(trigger.classes()).toContain('focus-visible:ring-2')
    expect(trigger.classes()).toContain('active:bg-ztx-surface-soft')
  })

  // 场景：Popover 中打开的子级全局浮层不应被父级误判为外部点击。
  it('点击另一个 ZTX 浮层时阻止父级 Popover 关闭', () => {
    // Given 一个使用轻量 Reka UI 宿主替身的 Popover。
    const wrapper = mount(ZPopover, {
      props: { label: '筛选' },
      global: {
        stubs: {
          PopoverRoot: { template: '<div><slot /></div>' },
          PopoverTrigger: { template: '<div><slot /></div>' },
          PopoverPortal: { template: '<div><slot /></div>' },
          PopoverContent: {
            name: 'PopoverContent',
            emits: ['interact-outside'],
            template: '<div v-bind="$attrs"><slot /></div>',
          },
        },
      },
    })
    const content = wrapper.findComponent({ name: 'PopoverContent' })
    expect(content.attributes('data-ztx-overlay')).toBeDefined()
    expect(content.classes()).toContain('max-h-[min(70dvh,42rem)]')
    expect(content.classes()).toContain('overflow-auto')
    const nestedOverlay = document.createElement('div')
    nestedOverlay.setAttribute('data-ztx-overlay', '')
    document.body.appendChild(nestedOverlay)
    const originalEvent = new Event('pointerdown', { bubbles: true })
    nestedOverlay.dispatchEvent(originalEvent)
    const interaction = new CustomEvent('interact-outside', {
      cancelable: true,
      detail: { originalEvent },
    })

    // When 子级 Toast / Dialog 等浮层收到交互事件。
    content.vm.$emit('interact-outside', interaction)

    // Then 父级 Popover 阻止该事件继续触发外部关闭。
    expect(interaction.defaultPrevented).toBe(true)
    nestedOverlay.remove()
    wrapper.unmount()
  })

  // 场景：点击真正的外部页面区域仍应允许 Popover 正常关闭。
  it('普通页面外部点击不阻止关闭', () => {
    // Given 一个 Popover 与普通页面区域。
    const wrapper = mount(ZPopover, {
      props: { label: '筛选' },
      global: {
        stubs: {
          PopoverRoot: { template: '<div><slot /></div>' },
          PopoverTrigger: { template: '<div><slot /></div>' },
          PopoverPortal: { template: '<div><slot /></div>' },
          PopoverContent: {
            name: 'PopoverContent',
            emits: ['interact-outside'],
            template: '<div><slot /></div>',
          },
        },
      },
    })
    const outside = document.createElement('div')
    document.body.appendChild(outside)
    const originalEvent = new Event('pointerdown', { bubbles: true })
    outside.dispatchEvent(originalEvent)
    const interaction = new CustomEvent('interact-outside', {
      cancelable: true,
      detail: { originalEvent },
    })

    // When 用户点击普通页面区域。
    wrapper.findComponent({ name: 'PopoverContent' }).vm.$emit('interact-outside', interaction)

    // Then 事件未被阻止，Popover 可按默认行为关闭。
    expect(interaction.defaultPrevented).toBe(false)
    outside.remove()
    wrapper.unmount()
  })
})
