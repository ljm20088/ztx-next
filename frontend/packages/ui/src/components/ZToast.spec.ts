import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ZToast from './ZToast.vue'

afterEach(() => {
  vi.useRealTimers()
})

describe('ZToast', () => {
  // 场景：不同反馈等级应提供对应的辅助技术播报语义。
  it('按状态使用 alert 或 status 播报', () => {
    // Given 一条危险级别的通知。
    const wrapper = mount(ZToast, {
      props: { modelValue: true, title: '保存失败', description: '请检查网络连接。', tone: 'danger', duration: 0 },
    })

    // When 通知显示。
    // Then 以 assertive alert 播报，且正文可读。
    expect(wrapper.get('[role="alert"]').attributes('aria-live')).toBe('assertive')
    expect(wrapper.text()).toContain('保存失败')
    expect(wrapper.text()).toContain('请检查网络连接。')
  })

  // 场景：用户可主动关闭通知，且通知在配置时长后自动关闭。
  it('支持手动关闭和自动关闭', async () => {
    // Given 一条可关闭通知，配置一秒后自动消失。
    vi.useFakeTimers()
    const wrapper = mount(ZToast, { props: { modelValue: true, title: '已保存', tone: 'success', duration: 1000 } })

    // When 用户点击关闭。
    const closeButton = wrapper.get('button[aria-label="关闭通知"]')
    expect(closeButton.classes()).toContain('ztx-focus-ring')
    expect(closeButton.classes()).not.toContain('focus-visible:ring-2')
    await closeButton.trigger('click')

    // Then 组件通知父级关闭。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    wrapper.unmount()

    // Given 一条未被手动关闭的新通知。
    const timed = mount(ZToast, { props: { modelValue: true, title: '处理中', duration: 1000 } })

    // When 到达自动关闭时长。
    vi.advanceTimersByTime(1000)

    // Then 通知请求父级关闭。
    expect(timed.emitted('update:modelValue')?.at(-1)).toEqual([false])
    timed.unmount()
  })

  // 场景：统一通知宿主可在 Toast 正文下方放置结构化详情与操作。
  it('支持详情和操作插槽', () => {
    // Given 一条包含错误编号和复制操作的错误通知。
    const wrapper = mount(ZToast, {
      props: { title: '保存失败', tone: 'danger', duration: 0 },
      slots: {
        details: '<span>错误码：VERSION_CONFLICT</span>',
        actions: '<button>复制错误编号</button>',
      },
    })

    // When 通知渲染完成。
    // Then 详情和操作仍处于同一条 Toast 反馈中。
    expect(wrapper.text()).toContain('错误码：VERSION_CONFLICT')
    expect(wrapper.get('button').text()).toBe('复制错误编号')
  })
})
