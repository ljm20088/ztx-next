import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ZSelect from './ZSelect.vue'

describe('ZSelect', () => {
  // 场景：统一选择器应展示当前值，并使用 ZTX 控件视觉与可访问名称。
  it('呈现选项值和统一控件状态', () => {
    // Given 一个具有两个选项的选择器。
    const wrapper = mount(ZSelect, {
      props: {
        modelValue: 'supplier',
        ariaLabel: '搜索字段范围',
        options: [
          { value: '__all__', label: '全部字段' },
          { value: 'supplier', label: '供应商' },
        ],
      },
    })
    // When 用户查看选择器。
    const trigger = wrapper.get('button[aria-label="搜索字段范围"]')
    // Then 当前选项可见，且使用统一的边框和焦点 token。
    expect(trigger.text()).toContain('供应商')
    expect(trigger.classes()).toContain('border-ztx-border-strong')
    expect(trigger.classes()).toContain('focus:border-ztx-primary')
  })
  // 场景：用户选择另一个选项时，组件必须向父级发出 v-model 更新。
  it('选择菜单项时发出更新值', async () => {
    // Given 当前选择 supplier，且菜单中还有全部字段选项。
    const wrapper = mount(ZSelect, {
      attachTo: document.body,
      props: {
        modelValue: 'supplier',
        ariaLabel: '搜索字段范围',
        options: [
          { value: '__all__', label: '全部字段' },
          { value: 'supplier', label: '供应商' },
        ],
      },
    })
    // When 打开菜单并选择全部字段。
    await wrapper.get('button[aria-label="搜索字段范围"]').trigger('click')
    await flushPromises()
    const option = document.body.querySelector('[role="option"]') as HTMLElement
    option.click()
    await flushPromises()
    // Then v-model 发出新值，触发器显示更新后的标签。
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['__all__'])
    expect(wrapper.get('button[aria-label="搜索字段范围"]').text()).toContain('全部字段')
    wrapper.unmount()
  })

})
