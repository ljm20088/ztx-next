import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZStatusTag from './ZStatusTag.vue'

describe('ZStatusTag', () => {
  // 场景：常见业务状态应映射到一致的语义颜色，并保留可读文本。
  it('根据状态推断语义色并显示本地化标签', () => {
    // Given 已完成状态及本地化显示文本。
    const wrapper = mount(ZStatusTag, { props: { status: 'completed', label: '已完成' } })

    // When 组件完成渲染。
    // Then 使用成功色、状态点和用户可读文本。
    expect(wrapper.text()).toContain('已完成')
    expect(wrapper.find('.ztx-badge').classes()).toContain('text-ztx-success')
    expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(true)
  })

  // 场景：业务元数据可显式覆盖状态推断结果。
  it('允许元数据显式指定语义色', () => {
    const wrapper = mount(ZStatusTag, { props: { status: 'pending', label: '待确认', tone: 'info' } })
    expect(wrapper.text()).toContain('待确认')
    expect(wrapper.find('.ztx-badge').classes()).toContain('text-ztx-primary-strong')
  })
})
