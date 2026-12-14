import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { ZButton } from '@ztx/ui'

describe('ZButton', () => {
  // 场景：按钮应由组件 API 统一控制外观和禁用状态。
  it('呈现 ZTX 样式 API 并传递禁用状态', () => {
    // Given 使用 ZTX 自有 Button 组件
    const wrapper = mount(ZButton, { props: { variant: 'secondary', size: 'sm', disabled: true }, slots: { default: '保存' } })
    // When 组件完成渲染
    // Then 文本、尺寸、外观和禁用状态均由 ZTX API 控制
    expect(wrapper.text()).toBe('保存')
    expect(wrapper.classes()).toContain('is-secondary')
    expect(wrapper.classes()).toContain('size-sm')
    expect(wrapper.classes()).toContain('h-ztx-control-sm')
    expect(wrapper.attributes('disabled')).toBeDefined()
  })

  // 场景：不同尺寸按钮应映射到统一控件高度 Token。
  it('按尺寸使用小、中、大控件高度 Token', () => {
    // Given 小、中、大三种按钮。
    const sizes = ['sm', 'md', 'lg'] as const
    const expectedHeights = ['h-ztx-control-sm', 'h-ztx-control', 'h-ztx-control-lg']

    // When 分别渲染不同尺寸。
    const wrappers = sizes.map(size => mount(ZButton, { props: { size } }))

    // Then 每种按钮都使用对应的共享高度 Token。
    wrappers.forEach((wrapper, index) => expect(wrapper.classes()).toContain(expectedHeights[index]))
  })
})
