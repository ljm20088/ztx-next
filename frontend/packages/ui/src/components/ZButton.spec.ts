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

  // 场景：主按钮文字颜色必须引用 on-primary Token，不能硬编码纯白。
  it('主按钮使用统一的 on-primary 文字色 Token', () => {
    // Given 一个主按钮。
    const wrapper = mount(ZButton, { props: { variant: 'primary' }, slots: { default: '保存' } })
    // When 主按钮渲染。
    // Then 前景色由主题 Token 决定。
    expect(wrapper.classes()).toContain('text-ztx-on-primary')
  })

  // 场景：危险操作按钮使用独立的语义前景色，不硬编码白色。
  it('危险按钮使用 on-danger 前景色 Token', () => {
    // Given 一个危险操作按钮。
    const wrapper = mount(ZButton, { props: { variant: 'danger' }, slots: { default: '删除' } })

    // Then 背景和前景色均来自危险操作语义 Token。
    expect(wrapper.classes()).toContain('bg-ztx-danger')
    expect(wrapper.classes()).toContain('text-ztx-on-danger')
    expect(wrapper.classes()).not.toContain('text-white')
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

  // 场景：提交过程中的按钮必须阻止重复操作并向辅助技术暴露忙碌状态。
  it('加载时禁用重复提交并显示可访问的忙碌状态', () => {
    // Given 一个正在提交的按钮。
    const wrapper = mount(ZButton, { props: { loading: true }, slots: { default: '保存' } })

    // When 按钮处于加载状态。
    // Then 按钮不可重复触发，忙碌指示器不重复朗读按钮文本。
    expect(wrapper.attributes('disabled')).toBeDefined()
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.find('[aria-hidden="true"]').exists()).toBe(true)
    expect(wrapper.text()).toBe('保存')
  })

  // 场景：键盘聚焦和按下状态应使用统一的主题反馈。
  it('提供清晰的键盘焦点和按下反馈样式', () => {
    const wrapper = mount(ZButton)
    expect(wrapper.classes()).toContain('ztx-focus-ring')
    expect(wrapper.classes()).toContain('active:translate-y-px')
  })
})
