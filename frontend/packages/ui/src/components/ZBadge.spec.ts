import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZBadge from './ZBadge.vue'

describe('ZBadge', () => {
  // 场景：徽标应使用统一尺寸和语义色，不只依赖颜色传递状态。
  it('呈现默认中性徽标和紧凑尺寸', () => {
    // Given 一个默认徽标。
    const wrapper = mount(ZBadge, { slots: { default: '草稿' } })

    // When 读取徽标。
    // Then 显示文本、紧凑尺寸和中性语义样式。
    expect(wrapper.text()).toBe('草稿')
    expect(wrapper.classes()).toContain('min-h-5')
    expect(wrapper.classes()).toContain('border-ztx-border')
  })

  // 场景：成功、警告和危险徽标均使用明确的文字语义色。
  it('支持成功、警告和危险状态', () => {
    const tones = [
      ['success', 'text-ztx-success-text', 'bg-ztx-success-soft'],
      ['warning', 'text-ztx-warning-text', 'bg-ztx-warning-soft'],
      ['danger', 'text-ztx-danger-text', 'bg-ztx-danger-soft'],
    ] as const
    tones.forEach(([tone, className, backgroundClass]) => {
      const wrapper = mount(ZBadge, { props: { tone, size: 'md', dot: true }, slots: { default: '状态' } })
      expect(wrapper.classes()).toContain(className)
      expect(wrapper.classes()).toContain(backgroundClass)
      expect(wrapper.classes()).toContain('min-h-6')
      expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(true)
    })
  })
})
