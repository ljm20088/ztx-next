import { describe, expect, it } from 'vitest'
import { Circle } from 'lucide-vue-next'
import { mount } from '@vue/test-utils'
import ZIcon from './ZIcon.vue'

describe('ZIcon', () => {
  // 场景：图标尺寸优先使用共享尺寸档位，避免业务页面反复声明任意像素值。
  it('将命名尺寸映射到主题 Token', () => {
    // Given 一个使用小号尺寸的图标。
    const wrapper = mount(ZIcon, { props: { icon: Circle, size: 'sm' } })

    // Then SVG 尺寸引用共享 Token，装饰性图标不会重复进入读屏顺序。
    expect(wrapper.get('svg').attributes('style')).toContain('width: var(--ztx-icon-size-sm)')
    expect(wrapper.get('svg').attributes('style')).toContain('height: var(--ztx-icon-size-sm)')
    expect(wrapper.get('svg').attributes('aria-hidden')).toBe('true')
  })

  // 场景：保留旧调用方直接传数字尺寸的兼容性。
  it('兼容显式数字尺寸和可访问名称', () => {
    // Given 一个使用 24px 并提供名称的图标。
    const wrapper = mount(ZIcon, { props: { icon: Circle, size: 24, label: '已完成' } })

    // Then SVG 保留原始数字尺寸与可访问名称。
    expect(wrapper.get('svg').attributes('width')).toBe('24')
    expect(wrapper.get('svg').attributes('height')).toBe('24')
    expect(wrapper.get('svg').attributes('aria-label')).toBe('已完成')
    expect(wrapper.get('svg').attributes('aria-hidden')).toBeUndefined()
  })
})
