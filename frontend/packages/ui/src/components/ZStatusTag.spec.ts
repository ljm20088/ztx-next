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
    expect(wrapper.find('.ztx-badge').classes()).toContain('text-ztx-success-text')
    expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(true)
  })

  // 场景：采购单据草稿、已关闭和已取消状态应使用不同语义色，并保留文字。
  it('映射采购单据生命周期状态', () => {
    // Given 草稿、已关闭和已取消三种单据状态。
    const cases = [
      { status: 'Draft', label: '草稿', tone: 'text-ztx-text-secondary' },
      { status: 'Closed', label: '已关闭', tone: 'text-ztx-text-secondary' },
      { status: 'Cancelled', label: '已取消', tone: 'text-ztx-danger-text' },
    ]

    // When 分别渲染状态标签。
    for (const item of cases) {
      const wrapper = mount(ZStatusTag, { props: { status: item.status, label: item.label } })

      // Then 标签文字与语义颜色同时表达状态。
      expect(wrapper.text()).toContain(item.label)
      expect(wrapper.find('.ztx-badge').classes()).toContain(item.tone)
      if (item.status === 'Closed') {
        expect(wrapper.find('.ztx-badge').classes()).toContain('bg-ztx-surface-soft')
      }
      wrapper.unmount()
    }
  })

  // 场景：业务元数据可显式覆盖状态推断结果。
  it('允许元数据显式指定语义色', () => {
    const wrapper = mount(ZStatusTag, { props: { status: 'pending', label: '待确认', tone: 'info' } })
    expect(wrapper.text()).toContain('待确认')
    expect(wrapper.find('.ztx-badge').classes()).toContain('text-ztx-primary-strong')
  })
})
