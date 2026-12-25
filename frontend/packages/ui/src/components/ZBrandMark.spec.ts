import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZBrandMark from './ZBrandMark.vue'

describe('ZBrandMark', () => {
  // 场景：工作区与登录页的品牌标记必须使用同一图形，仅按场景调整尺寸。
  it('使用统一品牌图形和尺寸 Token', () => {
    // Given 紧凑工作区与较大的登录页品牌标记。
    const compact = mount(ZBrandMark)
    const large = mount(ZBrandMark, { props: { size: 'lg' } })

    // When 分别渲染两个尺寸。
    // Then 两者共用同一图形，且装饰标记不会重复进入辅助技术朗读顺序。
    expect(compact.attributes('aria-hidden')).toBe('true')
    expect(large.attributes('aria-hidden')).toBe('true')
    expect(compact.classes()).toContain('size-ztx-brand-mark-sm')
    expect(large.classes()).toContain('size-ztx-brand-mark-lg')
    expect(compact.find('svg').exists()).toBe(true)
    expect(large.find('svg').exists()).toBe(true)
  })
})
