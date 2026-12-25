import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZIconButton from './ZIconButton.vue'

describe('ZIconButton', () => {
  // 场景：图标按钮必须提供可访问名称，并统一键盘焦点和按下反馈。
  it('提供可访问名称和清晰的交互状态', () => {
    // Given 一个用于刷新的图标按钮。
    const wrapper = mount(ZIconButton, {
      props: { label: '刷新' },
      global: { stubs: { ZTooltip: { template: '<div><slot /></div>' } } },
      slots: { default: '<span aria-hidden="true">↻</span>' },
    })
    const button = wrapper.get('button')

    // When 按钮完成渲染。
    // Then 名称、焦点、按下状态由共享组件统一提供。
    expect(button.attributes('aria-label')).toBe('刷新')
    expect(button.classes()).toContain('ztx-focus-ring')
    expect(button.classes()).toContain('active:bg-ztx-surface-soft')
  })

  // 场景：关闭类紧凑按钮沿用共享焦点、可访问名称和尺寸标记。
  it('支持紧凑尺寸但保留统一交互样式', () => {
    // Given 一个紧凑的标签关闭按钮。
    const wrapper = mount(ZIconButton, {
      props: { label: '关闭采购订单', size: 'compact' },
      global: { stubs: { ZTooltip: { template: '<div><slot /></div>' } } },
    })
    const button = wrapper.get('button')

    // When 紧凑尺寸完成渲染。
    // Then 按钮仍使用统一焦点环，并提供明确的尺寸变体。
    expect(button.attributes('aria-label')).toBe('关闭采购订单')
    expect(button.classes()).toContain('ztx-focus-ring')
    expect(button.classes()).toContain('ztx-icon-button--compact')
  })

  // 场景：禁用图标按钮不能触发操作。
  it('禁用时阻止点击操作', async () => {
    // Given 一个禁用的图标按钮。
    const wrapper = mount(ZIconButton, {
      props: { label: '删除', disabled: true },
      global: { stubs: { ZTooltip: { template: '<div><slot /></div>' } } },
    })

    // When 尝试点击。
    await wrapper.get('button').trigger('click')

    // Then 按钮保持禁用且不发出点击事件。
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    expect(wrapper.emitted('click')).toBeUndefined()
  })
})
