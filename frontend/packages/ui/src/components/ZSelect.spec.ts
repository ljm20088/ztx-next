import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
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
    // Then 当前选项可见，且使用统一的边框、焦点和按下状态。
    expect(trigger.text()).toContain('供应商')
    expect(trigger.classes()).toContain('border-ztx-border-strong')
    expect(trigger.classes()).toContain('focus:border-ztx-primary')
    expect(trigger.classes()).toContain('focus-visible:outline-none')
    expect(trigger.classes()).toContain('active:bg-ztx-surface-soft')
  })
})
