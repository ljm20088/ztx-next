import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZSkeleton from './ZSkeleton.vue'

describe('ZSkeleton', () => {
  // 场景：布局占位必须保持明确尺寸且不进入辅助技术朗读顺序。
  it('支持明确尺寸、形状和装饰性语义', () => {
    // Given 一个列表占位条。
    const wrapper = mount(ZSkeleton, { props: { width: '72%', height: 12, shape: 'line' } })

    // Then 占位元素保留布局尺寸、动画和 aria-hidden。
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.attributes('style')).toContain('width: 72%')
    expect(wrapper.attributes('style')).toContain('height: 12px')
    expect(wrapper.classes()).toContain('animate-pulse')
    wrapper.unmount()
  })

  // 场景：静态块状占位可以关闭动画，减少非必要动效。
  it('支持静态方块和圆形占位', () => {
    // Given 一个不动画的块状占位和圆形占位。
    const block = mount(ZSkeleton, { props: { width: 160, height: 48, shape: 'block', animated: false } })
    const circle = mount(ZSkeleton, { props: { width: 32, height: 32, shape: 'circle' } })

    // Then 块状占位不动画，圆形宽高保持一致。
    expect(block.classes()).not.toContain('animate-pulse')
    expect(block.classes()).toContain('rounded-ztx-sm')
    expect(circle.attributes('style')).toContain('width: 32px')
    expect(circle.attributes('style')).toContain('height: 32px')
  })
})
