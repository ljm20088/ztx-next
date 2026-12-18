import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZDropdownMenuItem from './ZDropdownMenuItem.vue'

describe('ZDropdownMenuItem', () => {
  // 场景：菜单项应统一提供高亮反馈和禁用语义。
  it('呈现高亮状态样式并传递禁用状态', () => {
    // Given 一个禁用的导出菜单项，并用轻量宿主替代需要 MenuRoot 上下文的底层菜单项。
    const wrapper = mount(ZDropdownMenuItem, {
      props: { disabled: true },
      slots: { default: '导出' },
      global: {
        stubs: {
          DropdownMenuItem: {
            props: { disabled: Boolean },
            template: '<button v-bind="$attrs" :disabled="disabled"><slot /></button>',
          },
        },
      },
    })
    const item = wrapper.get('button')

    // When 菜单项完成渲染。
    // Then 高亮样式和禁用状态均使用统一语义。
    expect(item.text()).toBe('导出')
    expect(item.classes()).toContain('data-[highlighted]:bg-ztx-surface-warm')
    expect(item.classes()).toContain('ztx-focus-ring')
    expect(item.classes()).not.toContain('outline-none')
    expect(item.classes()).toContain('data-[disabled]:text-ztx-disabled-text')
    expect(item.classes()).toContain('data-[disabled]:opacity-100')
    expect(item.attributes('disabled')).toBeDefined()
  })
})
