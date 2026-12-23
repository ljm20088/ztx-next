import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZRadio from './ZRadio.vue'

describe('ZRadio', () => {
  // 场景：单选项应按 value 更新所属单选组的模型值。
  it('选择选项时更新模型并保留组语义', async () => {
    // Given 一个名为范围的单选组，其中包含当前未选中的选项。
    const wrapper = mount(ZRadio, {
      props: { modelValue: 'all', value: 'mine', name: 'scope', ariaLabel: '仅看我的' },
      slots: { default: '仅看我的' },
    })
    const input = wrapper.get('input[type="radio"]')

    // When 用户选择该选项。
    await input.setValue(true)

    // Then 模型更新为该选项值，名称和键盘焦点样式可用。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['mine'])
    expect(input.attributes('name')).toBe('scope')
    expect(input.attributes('aria-label')).toBe('仅看我的')
    expect(input.classes()).toContain('ztx-radio-input')
    expect(input.classes()).toContain('ztx-focus-ring')
  })

  // 场景：禁用单选项不应接受用户操作。
  it('呈现禁用状态', () => {
    const wrapper = mount(ZRadio, { props: { value: 'archived', disabled: true } })
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.classes()).toContain('cursor-not-allowed')
  })
})
